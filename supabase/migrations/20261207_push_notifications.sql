-- Avisos no celular (notificações push do navegador / app).
-- push_subscriptions: cada aparelho que ativou os avisos.
-- push_config: chaves do servidor de avisos (VAPID). Criadas sozinhas pelo servidor no
-- primeiro uso; só o servidor (service role) lê esta tabela.

create table if not exists public.push_subscriptions (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    endpoint text not null unique,
    p256dh text not null,
    auth text not null,
    user_agent text,
    notify_messages boolean not null default true,
    notify_sales boolean not null default true,
    created_at timestamptz not null default now(),
    last_success_at timestamptz
);

create index if not exists push_subscriptions_user_idx on public.push_subscriptions(user_id);

alter table public.push_subscriptions enable row level security;

drop policy if exists "push_subscriptions_select_own" on public.push_subscriptions;
create policy "push_subscriptions_select_own" on public.push_subscriptions
    for select using (auth.uid() = user_id);

drop policy if exists "push_subscriptions_delete_own" on public.push_subscriptions;
create policy "push_subscriptions_delete_own" on public.push_subscriptions
    for delete using (auth.uid() = user_id);

create table if not exists public.push_config (
    id int primary key default 1 check (id = 1),
    vapid_public text not null,
    vapid_private text not null,
    created_at timestamptz not null default now()
);

-- Sem políticas: ninguém do lado do navegador lê; só o servidor.
alter table public.push_config enable row level security;
