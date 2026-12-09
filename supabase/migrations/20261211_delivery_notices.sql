-- ════════════════════════════════════════════════════════════════════
-- Avisos de entrega pelo número de suporte (Parte 2: combate ao frustrado)
-- 1) orders: data da entrega e última situação que a Logzz mandou.
-- 2) delivery_notice_settings: número de suporte, textos e interruptores
--    (tudo começa DESLIGADO).
-- 3) delivery_notices: fila e histórico dos avisos (1 de cada tipo por
--    pedido e data de entrega).
-- Idempotente. Escrita só pelo servidor; o dono só lê o que é dele.
-- ════════════════════════════════════════════════════════════════════

ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS delivery_date DATE;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS logzz_status TEXT;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS logzz_status_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_orders_delivery_date ON public.orders(delivery_date, status) WHERE delivery_date IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.delivery_notice_settings (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    support_instance_id UUID REFERENCES public.whatsapp_instances(id) ON DELETE SET NULL,
    company_name TEXT,
    send_scheduled BOOLEAN NOT NULL DEFAULT false,      -- 1. pedido agendado
    send_delivery_day BOOLEAN NOT NULL DEFAULT false,   -- 2. dia da entrega (8h)
    send_not_delivered BOOLEAN NOT NULL DEFAULT false,  -- 3. não conseguiu entregar
    alert_owner BOOLEAN NOT NULL DEFAULT false,         -- aviso ao dono quando não entregar
    text_scheduled TEXT,                                -- vazio = texto padrão
    text_delivery_day TEXT,
    text_not_delivered TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.delivery_notices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
    contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
    kind TEXT NOT NULL,
    ref TEXT NOT NULL DEFAULT '',          -- data da entrega (AAAA-MM-DD) a que o aviso se refere
    scheduled_for TIMESTAMPTZ NOT NULL DEFAULT now(),
    status TEXT NOT NULL DEFAULT 'pendente',
    detail TEXT,
    sent_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_delivery_notice_kind CHECK (kind IN ('agendado', 'dia_entrega', 'nao_entregue')),
    CONSTRAINT chk_delivery_notice_status CHECK (status IN ('pendente', 'enviando', 'enviado', 'falhou', 'pulado')),
    CONSTRAINT uq_delivery_notice UNIQUE (order_id, kind, ref)
);
CREATE INDEX IF NOT EXISTS idx_delivery_notices_due ON public.delivery_notices(status, scheduled_for) WHERE status = 'pendente';
CREATE INDEX IF NOT EXISTS idx_delivery_notices_user ON public.delivery_notices(user_id, created_at DESC);
-- Follow-up: "a última coisa que essa cliente recebeu foi um aviso de entrega?"
CREATE INDEX IF NOT EXISTS idx_delivery_notices_contact ON public.delivery_notices(contact_id, sent_at DESC) WHERE status = 'enviado';

ALTER TABLE public.delivery_notice_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_notices ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'delivery_notice_settings' AND policyname = 'Owner reads own delivery settings') THEN
        CREATE POLICY "Owner reads own delivery settings" ON public.delivery_notice_settings FOR SELECT USING (user_id = auth.uid());
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'delivery_notices' AND policyname = 'Owner reads own delivery notices') THEN
        CREATE POLICY "Owner reads own delivery notices" ON public.delivery_notices FOR SELECT USING (user_id = auth.uid());
    END IF;
END $$;

-- Reversão:
--   DROP TABLE IF EXISTS public.delivery_notices;
--   DROP TABLE IF EXISTS public.delivery_notice_settings;
--   DROP INDEX IF EXISTS idx_orders_delivery_date;
--   ALTER TABLE public.orders DROP COLUMN IF EXISTS logzz_status_at, DROP COLUMN IF EXISTS logzz_status, DROP COLUMN IF EXISTS delivery_date;
