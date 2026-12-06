-- ════════════════════════════════════════════════════════════════════
-- Conexão MCP com o Claude (claude.ai, app do Claude ou Claude Code).
--   mcp_connections: links secretos de conexão. Guardamos só o "hash" do
--     link (nunca o link em si). O dono gera e desliga em Configurações.
--   mcp_audit_log:   tudo o que o Claude mudou no CRM por essa conexão.
-- Acesso só pelo servidor (chave de serviço): RLS ligado e sem políticas,
-- então ninguém lê essas tabelas direto pelo navegador.
-- ════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.mcp_connections (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    name TEXT NOT NULL DEFAULT 'Claude',
    token_hash TEXT NOT NULL UNIQUE,
    token_hint TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_used_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_mcp_connections_user ON public.mcp_connections (user_id);
ALTER TABLE public.mcp_connections ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.mcp_audit_log (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    connection_id UUID REFERENCES public.mcp_connections(id) ON DELETE SET NULL,
    tool TEXT NOT NULL,
    target_id UUID,
    summary TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_mcp_audit_user ON public.mcp_audit_log (user_id, created_at DESC);
ALTER TABLE public.mcp_audit_log ENABLE ROW LEVEL SECURITY;

-- Reversão:
--   DROP TABLE IF EXISTS public.mcp_audit_log;
--   DROP TABLE IF EXISTS public.mcp_connections;
