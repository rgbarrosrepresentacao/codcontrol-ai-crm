-- ════════════════════════════════════════════════════════════════════
-- Venda por link — Parte A: avisos das plataformas de pagamento
-- (Kiwify, Hotmart, Cakto, Eduzz, Ticto e outras).
-- 1) payment_webhooks: o link secreto de cada conta (guardado como hash).
-- 2) payment_events: cada aviso recebido (sem CPF, cartão e senhas).
-- 3) orders: venda por link vira pedido com sale_type = 'link' e as
--    situações aguardando_pagamento / pago / cancelado.
-- Idempotente. Escrita só pelo servidor; o dono só lê o que é dele.
-- ════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.payment_webhooks (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,          -- sha256 do segredo do link
    token_encrypted TEXT NOT NULL,            -- o link, para mostrar de novo na tela
    last_received_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.payment_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    platform TEXT NOT NULL,                   -- kiwify, hotmart, cakto, eduzz, ticto, outra
    kind TEXT NOT NULL,                       -- pago, aguardando, cancelado, recusado, expirado, carrinho, outro
    raw_event TEXT,
    ref TEXT,                                 -- código da venda na plataforma
    buyer_name TEXT,
    buyer_email TEXT,
    buyer_phone TEXT,
    product TEXT,
    amount NUMERIC(12,2),
    fee NUMERIC(12,2),
    result TEXT,                              -- o que o CRM fez com o aviso (texto curto)
    matched_order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
    matched_contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
    payload JSONB,                            -- aviso sem dados sensíveis
    received_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_payment_events_user ON public.payment_events(user_id, received_at DESC);

ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS sale_type TEXT NOT NULL DEFAULT 'entrega';  -- entrega | link
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS payment_platform TEXT;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS payment_ref TEXT;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS payment_fee NUMERIC(12,2);
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ;
CREATE UNIQUE INDEX IF NOT EXISTS uq_orders_payment_ref ON public.orders(user_id, payment_platform, payment_ref) WHERE payment_ref IS NOT NULL;

ALTER TABLE public.payment_webhooks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_events ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'payment_events' AND policyname = 'Owner reads own payment events') THEN
        CREATE POLICY "Owner reads own payment events" ON public.payment_events FOR SELECT USING (user_id = auth.uid());
    END IF;
END $$;

-- Reversão:
--   DROP INDEX IF EXISTS public.uq_orders_payment_ref;
--   ALTER TABLE public.orders DROP COLUMN IF EXISTS paid_at, DROP COLUMN IF EXISTS payment_fee,
--     DROP COLUMN IF EXISTS payment_ref, DROP COLUMN IF EXISTS payment_platform, DROP COLUMN IF EXISTS sale_type;
--   DROP TABLE IF EXISTS public.payment_events;
--   DROP TABLE IF EXISTS public.payment_webhooks;
