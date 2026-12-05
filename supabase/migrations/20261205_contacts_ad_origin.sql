-- ════════════════════════════════════════════════════════════════════
-- B9 / preparação P1.1 — Origem do lead (anúncio Click-to-WhatsApp)
-- Gravada na PRIMEIRA mensagem vinda de anúncio; nunca sobrescrita.
-- Idempotente. O código funciona sem esta migração (só não grava).
-- ════════════════════════════════════════════════════════════════════

ALTER TABLE contacts ADD COLUMN IF NOT EXISTS origin_source TEXT;          -- ex: anuncio "Escova X" id:1203...
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS origin_ad JSONB;             -- dados extraídos do anúncio (source, sourceId, sourceUrl, title, ctwaClid)
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS origin_captured_at TIMESTAMPTZ;

-- A tela "Desempenho" já lê esta coluna; garante que exista.
ALTER TABLE campaign_intelligence_logs ADD COLUMN IF NOT EXISTS origin_source TEXT;

CREATE INDEX IF NOT EXISTS idx_contacts_origin_source
    ON contacts(user_id, origin_source) WHERE origin_source IS NOT NULL;

-- Reversão:
--   DROP INDEX IF EXISTS idx_contacts_origin_source;
--   ALTER TABLE contacts DROP COLUMN IF EXISTS origin_source, DROP COLUMN IF EXISTS origin_ad, DROP COLUMN IF EXISTS origin_captured_at;
