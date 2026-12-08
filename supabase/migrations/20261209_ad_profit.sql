-- ════════════════════════════════════════════════════════════════════
-- Lucro por anúncio
-- 1) ad_profit_settings: contas de anúncio, custos da entrega e aviso de venda à Meta.
-- 2) ad_spend_daily: gasto de cada anúncio por dia, puxado da Meta.
-- Idempotente. Escrita só pelo servidor (service role); o dono só lê o que é dele.
-- ════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.ad_profit_settings (
    user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
    ad_account_ids TEXT[] NOT NULL DEFAULT '{}',          -- só números, sem "act_"
    token_encrypted TEXT,                                 -- vazio = usa a chave da API Oficial do WhatsApp
    cost_per_delivered NUMERIC(10,2) NOT NULL DEFAULT 0,  -- frete + taxa por pedido entregue
    cost_per_frustrated NUMERIC(10,2) NOT NULL DEFAULT 0, -- custo de um pedido que voltou
    dataset_id TEXT,                                      -- conjunto de dados (Pixel) que recebe as vendas
    send_purchase BOOLEAN NOT NULL DEFAULT false,         -- avisar a Meta quando a IA fechar venda de anúncio
    last_sync_at TIMESTAMPTZ,
    last_sync_error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ad_profit_costs_positive CHECK (cost_per_delivered >= 0 AND cost_per_frustrated >= 0)
);

CREATE TABLE IF NOT EXISTS public.ad_spend_daily (
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    ad_account_id TEXT NOT NULL,
    day DATE NOT NULL,                     -- dia no fuso da conta de anúncio
    ad_id TEXT NOT NULL,
    ad_name TEXT,
    adset_name TEXT,
    campaign_name TEXT,
    spend NUMERIC(12,2) NOT NULL DEFAULT 0,
    impressions INTEGER NOT NULL DEFAULT 0,
    clicks INTEGER NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, ad_id, day)
);
CREATE INDEX IF NOT EXISTS idx_ad_spend_daily_user_day ON public.ad_spend_daily(user_id, day);

-- Busca rápida dos contatos vindos de cada anúncio.
CREATE INDEX IF NOT EXISTS idx_contacts_origin_ad_id
    ON public.contacts(user_id, (origin_ad->>'sourceId')) WHERE origin_ad IS NOT NULL;

ALTER TABLE public.ad_profit_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_spend_daily ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'ad_profit_settings' AND policyname = 'Owner reads own ad_profit_settings') THEN
        CREATE POLICY "Owner reads own ad_profit_settings" ON public.ad_profit_settings FOR SELECT USING (user_id = auth.uid());
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'ad_spend_daily' AND policyname = 'Owner reads own ad_spend_daily') THEN
        CREATE POLICY "Owner reads own ad_spend_daily" ON public.ad_spend_daily FOR SELECT USING (user_id = auth.uid());
    END IF;
END $$;

-- Reversão:
--   DROP INDEX IF EXISTS idx_contacts_origin_ad_id;
--   DROP TABLE IF EXISTS public.ad_spend_daily;
--   DROP TABLE IF EXISTS public.ad_profit_settings;
