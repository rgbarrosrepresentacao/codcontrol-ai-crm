-- Lucro real: o que o dono recebe por pedido (comissão da Logzz) e as taxas que a Logzz cobra.
-- Preenchido pelos avisos da Logzz (com "atualizar sozinho" ligado). Vazio = conta como antes.
-- Para desfazer: ALTER TABLE orders DROP COLUMN logzz_commission, DROP COLUMN logzz_logistic_fee, DROP COLUMN logzz_financial_fee;
ALTER TABLE public.orders
    ADD COLUMN IF NOT EXISTS logzz_commission NUMERIC,
    ADD COLUMN IF NOT EXISTS logzz_logistic_fee NUMERIC,
    ADD COLUMN IF NOT EXISTS logzz_financial_fee NUMERIC;
