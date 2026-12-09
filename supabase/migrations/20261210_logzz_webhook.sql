-- ════════════════════════════════════════════════════════════════════
-- Situação do pedido vinda da Logzz (webhook)
-- 1) logzz_webhooks: o link secreto de cada dono (no banco: hash + cópia cifrada).
-- 2) logzz_webhook_events: cada aviso recebido, o que o CRM entendeu e o que fez.
-- 3) orders.logzz_order_id: depois do primeiro aviso, o pedido fica ligado ao da Logzz.
-- Idempotente. Escrita só pelo servidor (service role); o dono só lê o que é dele.
-- ════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.logzz_webhooks (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    token_encrypted TEXT NOT NULL,          -- para mostrar o link de novo ao dono
    auto_update BOOLEAN NOT NULL DEFAULT false, -- false = só escuta e guarda
    last_received_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.logzz_webhook_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    payload JSONB,
    status_raw TEXT,          -- situação como a Logzz escreveu
    mapped_status TEXT,       -- situação do CRM que corresponde (ou vazio)
    logzz_order_id TEXT,
    phone_tail TEXT,          -- só o DDD + 4 últimos dígitos, para conferência
    matched_order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
    applied BOOLEAN NOT NULL DEFAULT false,
    result TEXT
);
CREATE INDEX IF NOT EXISTS idx_logzz_events_user ON public.logzz_webhook_events(user_id, received_at DESC);

ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS logzz_order_id TEXT;
CREATE INDEX IF NOT EXISTS idx_orders_logzz_id ON public.orders(user_id, logzz_order_id) WHERE logzz_order_id IS NOT NULL;

ALTER TABLE public.logzz_webhooks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.logzz_webhook_events ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'logzz_webhook_events' AND policyname = 'Owner reads own logzz events') THEN
        CREATE POLICY "Owner reads own logzz events" ON public.logzz_webhook_events FOR SELECT USING (user_id = auth.uid());
    END IF;
END $$;
-- logzz_webhooks fica sem política: só o servidor lê (tem o link cifrado).

-- Reversão:
--   DROP INDEX IF EXISTS idx_orders_logzz_id;
--   ALTER TABLE public.orders DROP COLUMN IF EXISTS logzz_order_id;
--   DROP TABLE IF EXISTS public.logzz_webhook_events;
--   DROP TABLE IF EXISTS public.logzz_webhooks;
