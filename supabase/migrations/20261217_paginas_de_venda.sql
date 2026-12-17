-- Páginas de venda sob encomenda (17/12/2026)
-- O cliente pede a página no CRM e paga com o saldo de créditos (R$ 100 a página, R$ 20 cada ajuste).
-- O dono recebe o aviso, a página é criada e publicada em compramix.online/<endereço>.
--
-- Desfazer (rollback):
--   drop function if exists public.page_order_pay(uuid, uuid);
--   drop function if exists public.sales_page_hit(text, text);
--   drop table if exists public.sales_pages;
--   drop table if exists public.page_orders;
--   alter table public.ai_credit_transactions drop constraint ai_credit_transactions_kind_check;
--   alter table public.ai_credit_transactions add constraint ai_credit_transactions_kind_check
--     check (kind = any (array['recarga','bonus_teste','estorno','ajuste']));
--   delete from storage.buckets where id = 'page-assets';  -- só se estiver vazio

-- 1. O extrato de créditos passa a mostrar a compra de página e de ajuste.
alter table public.ai_credit_transactions drop constraint if exists ai_credit_transactions_kind_check;
alter table public.ai_credit_transactions add constraint ai_credit_transactions_kind_check
    check (kind = any (array['recarga','bonus_teste','estorno','ajuste','pagina_venda','ajuste_pagina']));

-- 2. Pedidos de página (e de ajuste numa página pronta).
create table if not exists public.page_orders (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references public.profiles(id) on delete cascade,
    kind text not null default 'pagina' check (kind in ('pagina','ajuste')),
    page_id uuid,                              -- ajuste: a página que vai mudar
    product_id uuid references public.products(id) on delete set null,
    product_name text not null,
    description text,                          -- o que é o produto, para quem é, preço, kits
    highlights text,                           -- o que quer destacar / o que mudar (ajuste)
    style text,                                -- jeito da página (cores, estilo, referências)
    cta_type text not null default 'whatsapp' check (cta_type in ('whatsapp','link')),
    whatsapp text,                             -- número que o botão abre
    checkout_url text,                         -- link de pagamento (cta_type = link)
    desired_slug text,                         -- endereço desejado: compramix.online/<isto>
    photos jsonb not null default '[]'::jsonb, -- endereços das fotos enviadas
    status text not null default 'aguardando_pagamento'
        check (status in ('aguardando_pagamento','na_fila','em_producao','pronta','cancelado')),
    price_micros bigint not null,
    paid_at timestamptz,
    delivered_at timestamptz,
    admin_note text,                           -- recado do dono para o cliente
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index if not exists page_orders_user_idx on public.page_orders (user_id, created_at desc);
create index if not exists page_orders_status_idx on public.page_orders (status, paid_at);
alter table public.page_orders enable row level security;
drop policy if exists "page_orders: dono lê o seu" on public.page_orders;
create policy "page_orders: dono lê o seu" on public.page_orders for select to authenticated using (auth.uid() = user_id);

-- 3. Páginas publicadas (o HTML pronto fica aqui; compramix.online/<slug> mostra).
create table if not exists public.sales_pages (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references public.profiles(id) on delete cascade,
    order_id uuid references public.page_orders(id) on delete set null,
    slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) between 3 and 60),
    title text not null,
    html text not null,
    whatsapp text,                             -- destino do botão /<slug>/whatsapp
    whatsapp_message text,                     -- mensagem pronta (a IA reconhece o produto)
    checkout_url text,                         -- destino do botão /<slug>/comprar
    status text not null default 'no_ar' check (status in ('no_ar','fora_do_ar')),
    visits integer not null default 0,
    whatsapp_clicks integer not null default 0,
    checkout_clicks integer not null default 0,
    published_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index if not exists sales_pages_user_idx on public.sales_pages (user_id);
alter table public.sales_pages enable row level security;
drop policy if exists "sales_pages: dono lê o seu" on public.sales_pages;
create policy "sales_pages: dono lê o seu" on public.sales_pages for select to authenticated using (auth.uid() = user_id);

alter table public.page_orders drop constraint if exists page_orders_page_fk;
alter table public.page_orders add constraint page_orders_page_fk foreign key (page_id) references public.sales_pages(id) on delete set null;

-- 4. Pagar o pedido com o saldo: tudo ou nada (confere saldo, desconta, lança no extrato, põe na fila).
create or replace function public.page_order_pay(p_user uuid, p_order uuid)
returns text
language plpgsql
security definer
set search_path to 'public'
as $$
declare
    v_order public.page_orders%rowtype;
    v_balance bigint;
begin
    select * into v_order from public.page_orders where id = p_order and user_id = p_user for update;
    if not found then return 'nao_encontrado'; end if;
    if v_order.status <> 'aguardando_pagamento' then return 'ja_pago'; end if;

    select balance_micros into v_balance from public.ai_wallets where user_id = p_user for update;
    if v_balance is null or v_balance < v_order.price_micros then return 'saldo_insuficiente'; end if;

    update public.ai_wallets set balance_micros = balance_micros - v_order.price_micros, updated_at = now() where user_id = p_user;
    insert into public.ai_credit_transactions (user_id, kind, amount_micros, source, external_id, note)
    values (p_user, case when v_order.kind = 'ajuste' then 'ajuste_pagina' else 'pagina_venda' end,
            -v_order.price_micros, 'pagina', 'pagina:' || p_order::text, v_order.product_name);
    update public.page_orders set status = 'na_fila', paid_at = now(), updated_at = now() where id = p_order;
    return 'pago';
end $$;
revoke all on function public.page_order_pay(uuid, uuid) from public, anon, authenticated;

-- 5. Contador de visitas e cliques (chamado pelo servidor ao mostrar a página).
create or replace function public.sales_page_hit(p_slug text, p_kind text)
returns void
language sql
security definer
set search_path to 'public'
as $$
    update public.sales_pages set
        visits = visits + case when p_kind = 'visita' then 1 else 0 end,
        whatsapp_clicks = whatsapp_clicks + case when p_kind = 'whatsapp' then 1 else 0 end,
        checkout_clicks = checkout_clicks + case when p_kind = 'comprar' then 1 else 0 end
    where slug = p_slug and status = 'no_ar';
$$;
revoke all on function public.sales_page_hit(text, text) from public, anon, authenticated;

-- 6. Fotos que o cliente manda para a página (públicas: vão aparecer na página).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('page-assets', 'page-assets', true, 8388608, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
