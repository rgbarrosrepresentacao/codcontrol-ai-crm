-- ════════════════════════════════════════════════════════════════════
-- Ficha de Produto: como a IA usa o preço promocional.
--   negociacao (padrão): começa no preço normal; promoção só se o cliente
--                        pedir desconto, achar caro ou estiver desistindo.
--   anunciada:           a promoção está em vigor e pode ser anunciada.
-- promo_starts_at / promo_ends_at (opcionais): fora do período a promoção
-- não existe para a IA. Aplicada no Supabase em 06/12/2026.
-- ════════════════════════════════════════════════════════════════════

ALTER TABLE products ADD COLUMN IF NOT EXISTS promo_rule TEXT NOT NULL DEFAULT 'negociacao';
ALTER TABLE products ADD COLUMN IF NOT EXISTS promo_starts_at DATE;
ALTER TABLE products ADD COLUMN IF NOT EXISTS promo_ends_at DATE;
ALTER TABLE products DROP CONSTRAINT IF EXISTS chk_products_promo_rule;
ALTER TABLE products ADD CONSTRAINT chk_products_promo_rule CHECK (promo_rule IN ('negociacao', 'anunciada'));

-- Reversão:
--   ALTER TABLE products DROP CONSTRAINT IF EXISTS chk_products_promo_rule;
--   ALTER TABLE products DROP COLUMN IF EXISTS promo_rule, DROP COLUMN IF EXISTS promo_starts_at, DROP COLUMN IF EXISTS promo_ends_at;
