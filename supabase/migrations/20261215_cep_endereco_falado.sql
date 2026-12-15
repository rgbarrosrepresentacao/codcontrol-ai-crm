-- ════════════════════════════════════════════════════════════════════
-- CEP pelo endereço falado: o CEP que o CRM achou nos Correios a partir
-- do endereço que a cliente falou (cidade, bairro e rua). Vale 7 dias.
-- Formato: {"cep":"65058-304","street":"Rua 20","neighborhood":"Jardim América","city":"São Luís","uf":"MA","at":"..."}
-- Idempotente. Nenhum dado existente muda.
-- ════════════════════════════════════════════════════════════════════
ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS address_lookup JSONB;

-- Reversão:
--   ALTER TABLE public.contacts DROP COLUMN IF EXISTS address_lookup;
