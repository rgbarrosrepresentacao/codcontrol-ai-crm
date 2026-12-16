-- Sócio no WhatsApp: o dono da conta conversa com o número da própria IA.
-- Começa DESLIGADO em todas as contas. Para desfazer:
--   ALTER TABLE owner_watch_settings DROP COLUMN socio_on; DROP TABLE socio_sessions;
ALTER TABLE public.owner_watch_settings
    ADD COLUMN IF NOT EXISTS socio_on BOOLEAN NOT NULL DEFAULT false;

-- Memória curta da conversa com o Sócio e a ação que espera o OK do dono (vale 10 minutos).
CREATE TABLE IF NOT EXISTS public.socio_sessions (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    history JSONB NOT NULL DEFAULT '[]'::jsonb,
    pending JSONB,
    pending_expires_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Só o servidor (chave de serviço) lê e grava; nenhum acesso pelo navegador.
ALTER TABLE public.socio_sessions ENABLE ROW LEVEL SECURITY;
