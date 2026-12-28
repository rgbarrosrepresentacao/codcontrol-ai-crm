-- ════════════════════════════════════════════════════════════════════
-- Lembrete de Pix/boleto não pago (item 8), pelo número oficial.
-- 1) payment_reminder_settings: ligar/desligar, tempo e nome da empresa
--    (tudo começa DESLIGADO).
-- 2) payment_reminders: fila e histórico (1 lembrete por pedido). Não
--    guarda telefone: ele é lido do pedido na hora de enviar.
-- Idempotente. Escrita só pelo servidor; o dono só lê o que é dele.
-- ════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.payment_reminder_settings (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    enabled BOOLEAN NOT NULL DEFAULT false,
    delay_minutes INTEGER NOT NULL DEFAULT 30 CHECK (delay_minutes IN (15, 30, 60, 180)),
    company_name TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.payment_reminders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
    contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
    scheduled_for TIMESTAMPTZ NOT NULL,
    status TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'enviando', 'enviado', 'falhou', 'pulado')),
    detail TEXT,
    sent_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_payment_reminder_order UNIQUE (order_id)
);
CREATE INDEX IF NOT EXISTS idx_payment_reminders_due ON public.payment_reminders(scheduled_for) WHERE status = 'pendente';
CREATE INDEX IF NOT EXISTS idx_payment_reminders_user ON public.payment_reminders(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payment_reminders_contact ON public.payment_reminders(contact_id, sent_at DESC) WHERE status = 'enviado';

ALTER TABLE public.payment_reminder_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_reminders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.payment_reminder_settings, public.payment_reminders FROM anon, authenticated;
GRANT SELECT ON public.payment_reminder_settings, public.payment_reminders TO authenticated;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'payment_reminder_settings' AND policyname = 'Owner reads own reminder settings') THEN
        CREATE POLICY "Owner reads own reminder settings" ON public.payment_reminder_settings FOR SELECT USING (user_id = auth.uid());
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'payment_reminders' AND policyname = 'Owner reads own reminders') THEN
        CREATE POLICY "Owner reads own reminders" ON public.payment_reminders FOR SELECT USING (user_id = auth.uid());
    END IF;
END $$;

-- Reversão:
--   DROP TABLE IF EXISTS public.payment_reminders;
--   DROP TABLE IF EXISTS public.payment_reminder_settings;
