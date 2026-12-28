-- ════════════════════════════════════════════════════════════════════
-- Pedido de avaliação no Google (item 8), pelo número oficial.
-- 1) orders.concluded_at: quando o pedido virou "entregue" ou "pago".
--    Um gatilho anota (o painel muda o status direto no banco). Pedidos
--    antigos ficam vazios: ninguém recebe pedido por compra antiga.
-- 2) review_settings: ligar/desligar, dias, nome e link (começa DESLIGADO).
-- 3) review_requests: fila e histórico (1 por pedido; os pedidos feitos
--    pelo botão na conversa não têm order_id). Não guarda telefone.
-- Idempotente. Escrita só pelo servidor; o dono só lê o que é dele.
-- ════════════════════════════════════════════════════════════════════

ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS concluded_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_orders_concluded ON public.orders(user_id, concluded_at) WHERE concluded_at IS NOT NULL;

CREATE OR REPLACE FUNCTION public.orders_set_concluded_at() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
    IF NEW.status NOT IN ('entregue', 'pago') THEN
        NEW.concluded_at := NULL;
    ELSIF TG_OP = 'INSERT' THEN
        NEW.concluded_at := now();
    ELSIF OLD.status NOT IN ('entregue', 'pago') THEN
        NEW.concluded_at := now();
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_orders_concluded_at ON public.orders;
CREATE TRIGGER trg_orders_concluded_at
    BEFORE INSERT OR UPDATE OF status ON public.orders
    FOR EACH ROW EXECUTE FUNCTION public.orders_set_concluded_at();

CREATE TABLE IF NOT EXISTS public.review_settings (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    enabled BOOLEAN NOT NULL DEFAULT false,
    enabled_at TIMESTAMPTZ,
    delay_days INTEGER NOT NULL DEFAULT 3 CHECK (delay_days IN (1, 3, 7, 15)),
    company_name TEXT,
    review_link TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.review_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    order_id UUID REFERENCES public.orders(id) ON DELETE CASCADE,
    contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
    scheduled_for TIMESTAMPTZ NOT NULL,
    status TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'enviando', 'enviado', 'falhou', 'pulado')),
    detail TEXT,
    sent_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_review_request_order UNIQUE (order_id)
);
CREATE INDEX IF NOT EXISTS idx_review_requests_due ON public.review_requests(scheduled_for) WHERE status = 'pendente';
CREATE INDEX IF NOT EXISTS idx_review_requests_user ON public.review_requests(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_review_requests_contact ON public.review_requests(contact_id, sent_at DESC) WHERE status = 'enviado';

ALTER TABLE public.review_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.review_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.review_settings, public.review_requests FROM anon, authenticated;
GRANT SELECT ON public.review_settings, public.review_requests TO authenticated;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'review_settings' AND policyname = 'Owner reads own review settings') THEN
        CREATE POLICY "Owner reads own review settings" ON public.review_settings FOR SELECT USING (user_id = auth.uid());
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'review_requests' AND policyname = 'Owner reads own review requests') THEN
        CREATE POLICY "Owner reads own review requests" ON public.review_requests FOR SELECT USING (user_id = auth.uid());
    END IF;
END $$;

-- Reversão:
--   DROP TABLE IF EXISTS public.review_requests;
--   DROP TABLE IF EXISTS public.review_settings;
--   DROP TRIGGER IF EXISTS trg_orders_concluded_at ON public.orders;
--   DROP FUNCTION IF EXISTS public.orders_set_concluded_at();
--   ALTER TABLE public.orders DROP COLUMN IF EXISTS concluded_at;
