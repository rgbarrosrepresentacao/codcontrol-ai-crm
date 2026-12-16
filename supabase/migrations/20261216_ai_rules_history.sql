-- Histórico das regras da IA: toda troca do manual de vendas (campanha), das regras gerais
-- (ai_configurations) ou do texto dos lembretes (followup_settings) guarda o texto de antes.
-- Vale para qualquer caminho (painel, Claude, Sócio, SQL). Cada dono só vê o próprio histórico.

create table if not exists public.ai_rules_history (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    kind text not null check (kind in ('manual', 'regras_gerais', 'lembretes')),
    target_id uuid not null,
    target_name text,
    old_text text not null,
    new_length integer,
    source text not null default 'sistema' check (source in ('painel', 'sistema', 'antes_15_12')),
    changed_at timestamptz not null default now()
);

create index if not exists ai_rules_history_user_idx on public.ai_rules_history (user_id, changed_at desc);
create index if not exists ai_rules_history_target_idx on public.ai_rules_history (target_id, changed_at desc);

alter table public.ai_rules_history enable row level security;

drop policy if exists "ai_rules_history_select_own" on public.ai_rules_history;
create policy "ai_rules_history_select_own" on public.ai_rules_history
    for select using ((select auth.uid()) = user_id);
-- Sem insert/update/delete para o usuário: só o gatilho (abaixo) escreve.

create or replace function public.ai_rules_history_record()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
    v_kind text;
    v_old text;
    v_new text;
    v_name text;
begin
    if tg_table_name = 'campaigns' then
        v_kind := 'manual'; v_old := old.system_prompt; v_new := new.system_prompt; v_name := new.name;
    elsif tg_table_name = 'ai_configurations' then
        v_kind := 'regras_gerais'; v_old := old.system_prompt; v_new := new.system_prompt; v_name := coalesce(nullif(new.bot_name, ''), 'Regras gerais');
    else
        v_kind := 'lembretes'; v_old := old.custom_prompt; v_new := new.custom_prompt; v_name := 'Texto dos lembretes';
    end if;

    if v_old is distinct from v_new and coalesce(btrim(v_old), '') <> '' then
        insert into public.ai_rules_history (user_id, kind, target_id, target_name, old_text, new_length, source)
        values (new.user_id, v_kind, new.id, v_name, v_old, length(coalesce(v_new, '')),
                case when auth.uid() is not null then 'painel' else 'sistema' end);

        -- Guarda no máximo as 100 últimas trocas de cada texto.
        delete from public.ai_rules_history
        where target_id = new.id and id in (
            select id from public.ai_rules_history where target_id = new.id
            order by changed_at desc offset 100
        );
    end if;
    return new;
end;
$$;

revoke all on function public.ai_rules_history_record() from public, anon, authenticated;

drop trigger if exists ai_rules_history_campaigns on public.campaigns;
create trigger ai_rules_history_campaigns after update of system_prompt on public.campaigns
    for each row execute function public.ai_rules_history_record();

drop trigger if exists ai_rules_history_ai_configurations on public.ai_configurations;
create trigger ai_rules_history_ai_configurations after update of system_prompt on public.ai_configurations
    for each row execute function public.ai_rules_history_record();

drop trigger if exists ai_rules_history_followup_settings on public.followup_settings;
create trigger ai_rules_history_followup_settings after update of custom_prompt on public.followup_settings
    for each row execute function public.ai_rules_history_record();
