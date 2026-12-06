-- ════════════════════════════════════════════════════════════════════
-- Ficha de Produto: cidades onde a Logzz entrega este produto.
-- Uma cidade por linha ("São Paulo - SP", "Guarulhos/SP") ou "SP" para o
-- estado inteiro. Vazio = entrega em todo o Brasil (sem conferência).
-- A IA consulta o CEP da cliente (ViaCEP) e confere nesta lista.
-- Substitui o antigo menu Logística (tabela logistics_rules, que estava vazia
-- e nunca foi ligada ao atendimento). Aplicada no Supabase em 06/12/2026.
-- ════════════════════════════════════════════════════════════════════

ALTER TABLE products ADD COLUMN IF NOT EXISTS delivery_cities TEXT;

-- Reversão:
--   ALTER TABLE products DROP COLUMN IF EXISTS delivery_cities;
