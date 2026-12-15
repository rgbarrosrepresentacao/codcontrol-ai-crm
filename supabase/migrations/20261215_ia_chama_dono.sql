-- ════════════════════════════════════════════════════════════════════
-- A IA chama o dono quando não sabe responder (conversa de venda).
-- owner_watch_settings.ask_owner_on: começa LIGADO; o dono desliga em
-- "Vigia e avisos". Quem ainda não tem linha na tabela também conta como ligado.
-- Idempotente. Nenhum dado existente muda.
-- ════════════════════════════════════════════════════════════════════
ALTER TABLE public.owner_watch_settings ADD COLUMN IF NOT EXISTS ask_owner_on BOOLEAN NOT NULL DEFAULT true;

-- Reversão:
--   ALTER TABLE public.owner_watch_settings DROP COLUMN IF EXISTS ask_owner_on;
