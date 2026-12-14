-- Créditos de IA: cada cliente pode usar a própria chave da OpenAI (como antes)
-- ou recarregar créditos dentro do CodControl. Nos créditos, o sistema cria um
-- projeto separado na OpenAI do dono do CodControl para cada cliente, e cada
-- resposta da IA desconta do saldo dele (pré-pago).
-- Valores em micro-reais (1 real = 1.000.000) para cobrar centavo por centavo.

create table if not exists public.ai_wallets (
    user_id uuid primary key references public.profiles(id) on delete cascade,
    mode text not null default 'own_key' check (mode in ('own_key', 'credits')),
    balance_micros bigint not null default 0,
    -- gasto liberado com saldo zero para não parar no meio de uma venda (o dono absorve, com limite)
    grace_used_micros bigint not null default 0,
    -- hash (sha256) da chave em uso, para saber de quem é cada gasto na OpenAI
    key_hash text,
    -- presente do teste grátis: uma vez por número de WhatsApp
    trial_whatsapp text,
    low_alert_at timestamptz,
    empty_alert_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create unique index if not exists ai_wallets_trial_whatsapp_uniq on public.ai_wallets(trial_whatsapp) where trial_whatsapp is not null;
create index if not exists ai_wallets_key_hash_idx on public.ai_wallets(key_hash);

-- Chave do projeto de cada cliente na OpenAI: só o servidor lê (sem regra de acesso = ninguém de fora).
create table if not exists public.ai_wallet_keys (
    user_id uuid primary key references public.profiles(id) on delete cascade,
    openai_project_id text not null,
    openai_service_account_id text,
    key_encrypted text not null,
    archived_at timestamptz,
    created_at timestamptz not null default now()
);

-- Cada uso da IA (resposta, áudio, transcrição) com o custo real e o valor descontado.
create table if not exists public.ai_usage (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references public.profiles(id) on delete cascade,
    kind text not null check (kind in ('chat', 'tts', 'transcricao')),
    model text,
    input_tokens integer not null default 0,
    cached_tokens integer not null default 0,
    output_tokens integer not null default 0,
    units integer not null default 0, -- letras (voz) ou bytes (áudio transcrito)
    cost_usd numeric(14, 8) not null default 0,
    charged_micros bigint not null default 0, -- 0 para quem usa a própria chave
    mode text not null,
    created_at timestamptz not null default now()
);
create index if not exists ai_usage_user_created_idx on public.ai_usage(user_id, created_at desc);

-- Movimentos do saldo: recargas, presente do teste, estornos e ajustes.
create table if not exists public.ai_credit_transactions (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references public.profiles(id) on delete cascade,
    kind text not null check (kind in ('recarga', 'bonus_teste', 'estorno', 'ajuste')),
    amount_micros bigint not null,
    source text not null,
    external_id text,
    note text,
    created_at timestamptz not null default now()
);
create unique index if not exists ai_credit_tx_external_uniq on public.ai_credit_transactions(external_id) where external_id is not null;
create index if not exists ai_credit_tx_user_idx on public.ai_credit_transactions(user_id, created_at desc);

alter table public.ai_wallets enable row level security;
alter table public.ai_wallet_keys enable row level security;
alter table public.ai_usage enable row level security;
alter table public.ai_credit_transactions enable row level security;

drop policy if exists "ai_wallets: dono lê o seu" on public.ai_wallets;
create policy "ai_wallets: dono lê o seu" on public.ai_wallets for select using (auth.uid() = user_id);
drop policy if exists "ai_usage: dono lê o seu" on public.ai_usage;
create policy "ai_usage: dono lê o seu" on public.ai_usage for select using (auth.uid() = user_id);
drop policy if exists "ai_credit_tx: dono lê o seu" on public.ai_credit_transactions;
create policy "ai_credit_tx: dono lê o seu" on public.ai_credit_transactions for select using (auth.uid() = user_id);
-- ai_wallet_keys: nenhuma regra → só o servidor (service role) acessa.

-- Desconta o uso. Nunca fica negativo: o que passar do saldo vai para a "folga" (grace).
create or replace function public.ai_wallet_debit(p_user uuid, p_micros bigint)
returns table (balance_micros bigint, grace_used_micros bigint)
language plpgsql security definer set search_path = public as $$
begin
    return query
    update public.ai_wallets w set
        balance_micros = greatest(w.balance_micros - p_micros, 0),
        grace_used_micros = w.grace_used_micros + greatest(p_micros - w.balance_micros, 0),
        updated_at = now()
    where w.user_id = p_user
    returning w.balance_micros, w.grace_used_micros;
end $$;

-- Recarga/estorno/presente, sem duplicar (external_id único). Devolve o novo saldo, ou null se já foi lançado.
create or replace function public.ai_wallet_credit(
    p_user uuid, p_micros bigint, p_kind text, p_source text, p_external_id text, p_note text
) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_balance bigint;
begin
    insert into public.ai_wallets (user_id) values (p_user) on conflict (user_id) do nothing;
    begin
        insert into public.ai_credit_transactions (user_id, kind, amount_micros, source, external_id, note)
        values (p_user, p_kind, p_micros, p_source, p_external_id, p_note);
    exception when unique_violation then
        return null;
    end;
    update public.ai_wallets w set
        balance_micros = greatest(w.balance_micros + p_micros, 0),
        grace_used_micros = case when p_micros > 0 then 0 else w.grace_used_micros end,
        low_alert_at = case when p_micros > 0 then null else w.low_alert_at end,
        empty_alert_at = case when p_micros > 0 then null else w.empty_alert_at end,
        updated_at = now()
    where w.user_id = p_user
    returning w.balance_micros into v_balance;
    return v_balance;
end $$;

revoke all on function public.ai_wallet_debit(uuid, bigint) from public, anon, authenticated;
revoke all on function public.ai_wallet_credit(uuid, bigint, text, text, text, text) from public, anon, authenticated;
