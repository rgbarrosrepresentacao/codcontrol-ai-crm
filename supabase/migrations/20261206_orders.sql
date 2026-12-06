-- ════════════════════════════════════════════════════════════════════
-- Pacote 2 — Pedidos (versão sem integração automática com a Logzz).
-- Cada venda confirmada pela cliente vira um pedido salvo, com os dados
-- de entrega e o valor combinado. O dono lança na Logzz e marca o status.
-- Tabela nova; não altera nenhuma tabela existente.
-- ════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS orders (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id              UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    contact_id           UUID REFERENCES contacts(id) ON DELETE SET NULL,
    conversation_id      UUID,
    campaign_id          UUID REFERENCES campaigns(id) ON DELETE SET NULL,
    product_id           UUID REFERENCES products(id) ON DELETE SET NULL,

    product_name         TEXT,
    variation            TEXT,            -- tamanho / cor / modelo
    quantity             INTEGER NOT NULL DEFAULT 1,
    total_price          NUMERIC(10,2),
    used_promo           BOOLEAN NOT NULL DEFAULT false,

    customer_name        TEXT,
    customer_phone       TEXT,
    cpf                  TEXT,
    cep                  TEXT,
    street               TEXT,
    number               TEXT,
    complement           TEXT,
    neighborhood         TEXT,
    city                 TEXT,
    state                TEXT,
    reference            TEXT,
    delivery_preference  TEXT,
    notes                TEXT,

    status               TEXT NOT NULL DEFAULT 'lancar',
    notification_status  TEXT NOT NULL DEFAULT 'pendente',
    raw_data             JSONB,

    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT chk_orders_status CHECK (status IN ('lancar', 'lancado', 'entregue', 'frustrado', 'cancelado')),
    CONSTRAINT chk_orders_notification CHECK (notification_status IN ('pendente', 'enviado', 'falhou', 'desligado'))
);

CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id, status, created_at DESC);

-- Trava contra pedido duplicado: no máximo 1 pedido "a lançar" por contato.
CREATE UNIQUE INDEX IF NOT EXISTS uq_orders_contact_pending ON orders(contact_id) WHERE status = 'lancar';

CREATE OR REPLACE FUNCTION orders_set_updated_at() RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

DROP TRIGGER IF EXISTS trg_orders_updated_at ON orders;
CREATE TRIGGER trg_orders_updated_at
    BEFORE UPDATE ON orders
    FOR EACH ROW EXECUTE FUNCTION orders_set_updated_at();

ALTER TABLE orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "orders_owner" ON orders;
CREATE POLICY "orders_owner" ON orders
    FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

-- Reversão (se precisar desfazer):
--   DROP TABLE IF EXISTS orders;
--   DROP FUNCTION IF EXISTS orders_set_updated_at();
