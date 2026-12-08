-- Conexão do Claude: cada link tem um nível de permissão escolhido pelo dono da conta.
-- ler    = só consulta (resumo, conversas, pedidos, produtos...)
-- editar = consulta + muda configurações, pedidos, pausa/devolve a IA numa conversa
-- total  = tudo do "editar" + mandar mensagem para um cliente e ligar/desligar a IA
alter table public.mcp_connections
    add column if not exists access_level text not null default 'editar';

alter table public.mcp_connections drop constraint if exists mcp_connections_access_level_check;
alter table public.mcp_connections
    add constraint mcp_connections_access_level_check check (access_level in ('ler', 'editar', 'total'));

-- Os links que já existem hoje são só do dono do CRM: ficam com acesso total.
update public.mcp_connections set access_level = 'total' where revoked_at is null;

create index if not exists mcp_audit_log_user_created_idx on public.mcp_audit_log(user_id, created_at desc);
