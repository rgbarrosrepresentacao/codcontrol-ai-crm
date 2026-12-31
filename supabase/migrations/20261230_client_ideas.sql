-- ════════════════════════════════════════════════════════════════════
-- Menu de ideias: o cliente escreve uma ideia, o dono do CodControl lê,
-- marca o andamento e responde. Só o servidor lê e grava (as telas passam
-- pela API, que confere quem é a pessoa).
-- Idempotente.
-- ════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.client_ideas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    message TEXT NOT NULL CHECK (char_length(message) BETWEEN 10 AND 1500),
    status TEXT NOT NULL DEFAULT 'nova' CHECK (status IN ('nova', 'analisando', 'vou_fazer', 'feito', 'nao_agora')),
    reply TEXT CHECK (char_length(reply) <= 1500),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_client_ideas_user ON public.client_ideas(user_id, created_at DESC);

ALTER TABLE public.client_ideas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.client_ideas FROM anon, authenticated;
GRANT ALL ON public.client_ideas TO service_role;

NOTIFY pgrst, 'reload schema';

-- Reversão:
--   DROP TABLE IF EXISTS public.client_ideas;
