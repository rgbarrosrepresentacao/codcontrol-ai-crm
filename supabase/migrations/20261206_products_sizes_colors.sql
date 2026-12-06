-- ════════════════════════════════════════════════════════════════════
-- Ficha de Produto: tamanhos, cores e tabela de medidas (roupas, calçados…).
--   sizes / colors: listas separadas por vírgula (ex: "P, M, G, GG").
--   size_guide:     tabela de medidas ou como escolher o tamanho.
-- Quando preenchidos, a IA só oferece essas opções e o pedido só é salvo
-- com o tamanho/cor escolhidos. Aplicada no Supabase em 06/12/2026.
-- ════════════════════════════════════════════════════════════════════

ALTER TABLE products ADD COLUMN IF NOT EXISTS sizes TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS colors TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS size_guide TEXT;

-- Reversão:
--   ALTER TABLE products DROP COLUMN IF EXISTS sizes, DROP COLUMN IF EXISTS colors, DROP COLUMN IF EXISTS size_guide;
