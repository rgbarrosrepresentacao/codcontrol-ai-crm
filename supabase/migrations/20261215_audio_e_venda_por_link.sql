-- ════════════════════════════════════════════════════════════════════
-- Áudio no atendimento + Venda por link (Parte B).
-- contacts.audio_preference: 'audio' (pediu áudio / não sabe ler) ou 'texto'.
-- contacts.checkout_sent_at: quando a IA mandou o link de pagamento.
-- products.sale_mode: 'entrega' (padrão, como sempre foi) ou 'link'.
-- products.checkout_url: link de pagamento geral (os das ofertas ficam em offers).
-- Idempotente. Nenhum dado existente muda.
-- ════════════════════════════════════════════════════════════════════

ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS audio_preference TEXT;
ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS checkout_sent_at TIMESTAMPTZ;
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS sale_mode TEXT NOT NULL DEFAULT 'entrega';
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS checkout_url TEXT;

-- Reversão:
--   ALTER TABLE public.products DROP COLUMN IF EXISTS checkout_url, DROP COLUMN IF EXISTS sale_mode;
--   ALTER TABLE public.contacts DROP COLUMN IF EXISTS checkout_sent_at, DROP COLUMN IF EXISTS audio_preference;
