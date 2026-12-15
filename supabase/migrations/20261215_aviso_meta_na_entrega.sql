-- ════════════════════════════════════════════════════════════════════
-- Etapa 2 do "Sócio do COD": anúncio aprende com a entrega.
-- ad_profit_settings.purchase_moment: quando avisar a Meta de um pedido
-- com pagamento na entrega. 'entrega' (padrão) = só quando vira Entregue;
-- 'pedido' = na hora em que a IA fecha o pedido (jeito antigo).
-- Venda paga por link e venda fechada à mão avisam sempre na hora.
-- Idempotente. Nenhum dado existente muda.
-- ════════════════════════════════════════════════════════════════════
ALTER TABLE public.ad_profit_settings
    ADD COLUMN IF NOT EXISTS purchase_moment TEXT NOT NULL DEFAULT 'entrega';

DO $$ BEGIN
    ALTER TABLE public.ad_profit_settings
        ADD CONSTRAINT chk_ad_profit_purchase_moment CHECK (purchase_moment IN ('pedido', 'entrega'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Reversão:
--   ALTER TABLE public.ad_profit_settings DROP CONSTRAINT IF EXISTS chk_ad_profit_purchase_moment;
--   ALTER TABLE public.ad_profit_settings DROP COLUMN IF EXISTS purchase_moment;
