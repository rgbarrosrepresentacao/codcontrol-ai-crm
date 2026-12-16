-- LGPD, parte 1: lista "Não contatar" (por conta), registro dos pedidos de apagar e
-- a função que apaga os dados de uma cliente de uma vez (só o servidor chama).

create table if not exists public.do_not_contact (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    phone_hash text not null,
    reason text not null check (reason in ('pediu_sair', 'dados_apagados')),
    created_at timestamptz not null default now(),
    unique (user_id, phone_hash)
);
alter table public.do_not_contact enable row level security;
drop policy if exists "do_not_contact_select_own" on public.do_not_contact;
create policy "do_not_contact_select_own" on public.do_not_contact
    for select using ((select auth.uid()) = user_id);

create table if not exists public.lgpd_requests (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    requested_by uuid,
    kind text not null default 'apagar_dados',
    removed jsonb not null default '{}'::jsonb,
    created_at timestamptz not null default now()
);
create index if not exists lgpd_requests_user_idx on public.lgpd_requests (user_id, created_at desc);
alter table public.lgpd_requests enable row level security;
drop policy if exists "lgpd_requests_select_own" on public.lgpd_requests;
create policy "lgpd_requests_select_own" on public.lgpd_requests
    for select using ((select auth.uid()) = user_id);

-- p_phone_regex: dígitos do número da cliente aceitando com/sem 55 e com/sem o 9 extra (montado no servidor).
-- p_phone_hash: código do número para a lista "Não contatar".
create or replace function public.lgpd_erase_contact(
    p_user_id uuid, p_contact_id uuid, p_requested_by uuid, p_phone_regex text, p_phone_hash text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_ids uuid[];
    v_convs uuid[];
    v_media text[];
    v_exact text := '^(' || coalesce(nullif(p_phone_regex, ''), '$^') || ')$';
    v_inside text := '(^|[^0-9])(' || coalesce(nullif(p_phone_regex, ''), '$^') || ')($|[^0-9])';
    r jsonb := '{}'::jsonb;
    n int;
    v_request uuid;
begin
    if not exists (select 1 from contacts where id = p_contact_id and user_id = p_user_id) then
        raise exception 'CONTATO_NAO_ENCONTRADO';
    end if;

    -- A mesma cliente pode ter um contato em cada número da loja (mesma conta).
    select array_agg(id) into v_ids from contacts
    where user_id = p_user_id
      and (id = p_contact_id
           or regexp_replace(coalesce(nullif(phone, ''), whatsapp_id, ''), '\D', '', 'g') ~ v_exact
           or regexp_replace(split_part(coalesce(whatsapp_id, ''), '@', 1), '\D', '', 'g') ~ v_exact);
    select coalesce(array_agg(id), '{}') into v_convs from conversations where contact_id = any(v_ids);
    r := r || jsonb_build_object('contatos', coalesce(array_length(v_ids, 1), 0));

    -- Textos que citam áudios/fotos da conversa (o servidor apaga os arquivos depois).
    select coalesce(array_agg(t), '{}') into v_media from (
        select content as t from messages where contact_id = any(v_ids) and content like '%chat-media%'
        union all
        select payload::text from messages where contact_id = any(v_ids) and payload::text like '%chat-media%'
    ) x;

    select count(*) into n from messages where contact_id = any(v_ids);
    r := r || jsonb_build_object('mensagens', n);

    -- Pedidos cancelados/frustrados: apaga nome, telefone, CPF e endereço (cidade/estado ficam para os números).
    with a as (
        update orders set customer_name = '(dados apagados)', customer_phone = null, cpf = null, cep = null,
            street = null, number = null, complement = null, neighborhood = null, reference = null,
            notes = null, raw_data = null, contact_id = null, conversation_id = null, updated_at = now()
        where user_id = p_user_id and contact_id = any(v_ids) and status in ('cancelado', 'frustrado')
        returning 1)
    select count(*) into n from a;
    r := r || jsonb_build_object('pedidos_anonimizados', n);

    -- Demais pedidos (venda feita): ficam guardados (obrigação legal), só desligados da conversa.
    with a as (
        update orders set contact_id = null, conversation_id = null, updated_at = now()
        where user_id = p_user_id and contact_id = any(v_ids)
        returning 1)
    select count(*) into n from a;
    r := r || jsonb_build_object('pedidos_guardados', n);

    with a as (delete from delivery_notices where user_id = p_user_id and contact_id = any(v_ids) returning 1)
    select count(*) into n from a;
    r := r || jsonb_build_object('avisos_entrega', n);

    delete from conversion_events where user_id = p_user_id and contact_id = any(v_ids);

    update meta_message_logs set recipient_phone = null
    where user_id = p_user_id
      and (conversation_id = any(v_convs) or regexp_replace(coalesce(recipient_phone, ''), '\D', '', 'g') ~ v_exact);

    update payment_events set buyer_name = null, buyer_email = null, buyer_phone = null, payload = null, raw_event = null
    where user_id = p_user_id
      and (matched_contact_id = any(v_ids) or regexp_replace(coalesce(buyer_phone, ''), '\D', '', 'g') ~ v_exact);

    -- Cópias brutas das mensagens que chegaram dos números desta conta.
    with a as (
        delete from webhook_jobs
        where status = 'done'
          and instance_name in (select instance_name from whatsapp_instances where user_id = p_user_id)
          and payload::text ~ v_inside
        returning 1)
    select count(*) into n from a;
    r := r || jsonb_build_object('copias_brutas', n);

    with a as (
        delete from blast_contacts
        where user_id = p_user_id and regexp_replace(coalesce(phone, ''), '\D', '', 'g') ~ v_exact
        returning 1)
    select count(*) into n from a;
    r := r || jsonb_build_object('listas_disparo', n);

    -- Conversas, mensagens, lembretes e registros da IA saem junto (apagamento em cascata).
    delete from contacts where id = any(v_ids) and user_id = p_user_id;

    if coalesce(p_phone_hash, '') <> '' then
        insert into do_not_contact (user_id, phone_hash, reason) values (p_user_id, p_phone_hash, 'dados_apagados')
        on conflict (user_id, phone_hash) do update set reason = 'dados_apagados';
    end if;

    insert into lgpd_requests (user_id, requested_by, removed) values (p_user_id, p_requested_by, r)
    returning id into v_request;

    return r || jsonb_build_object('request_id', v_request, 'media_texts', to_jsonb(v_media));
end;
$$;

revoke all on function public.lgpd_erase_contact(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.lgpd_erase_contact(uuid, uuid, uuid, text, text) to service_role;
