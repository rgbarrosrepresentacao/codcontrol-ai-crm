-- ════════════════════════════════════════════════════════════════════
-- P0.3 — Ficha de Produto
-- Uma ficha por produto, ligada (opcionalmente) a UMA campanha de
-- "Múltiplos Produtos". Quando a campanha tem ficha ativa (use_in_ai),
-- a IA recebe os fatos oficiais do produto. Sem ficha, nada muda.
--
-- Idempotente: pode ser rodada mais de uma vez.
-- ════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS products (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    campaign_id         UUID REFERENCES campaigns(id) ON DELETE SET NULL,

    name                TEXT NOT NULL,
    sku                 TEXT,
    status              TEXT NOT NULL DEFAULT 'teste',
    description         TEXT,
    benefits            TEXT,

    -- Preço e ofertas (o que a IA pode falar)
    regular_price       NUMERIC(10,2),
    promo_price         NUMERIC(10,2),
    offers              JSONB NOT NULL DEFAULT '[]'::jsonb,   -- [{ "label": "Kit 3 unidades", "price": 197.00 }]

    -- Interno (nunca vai para a IA)
    cost                NUMERIC(10,2),
    logzz_product_code  TEXT,

    -- Condições comerciais
    payment_terms       TEXT,
    delivery_regions    TEXT,
    delivery_time       TEXT,
    warranty            TEXT,
    policies            TEXT,
    availability        TEXT,

    -- Conhecimento de venda
    faqs                JSONB NOT NULL DEFAULT '[]'::jsonb,   -- [{ "q": "...", "a": "..." }]
    objections          JSONB NOT NULL DEFAULT '[]'::jsonb,   -- [{ "q": "objeção", "a": "resposta aprovada" }]
    approved_arguments  TEXT,
    approved_proofs     TEXT,

    use_in_ai           BOOLEAN NOT NULL DEFAULT true,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT chk_products_status CHECK (status IN ('teste', 'vencedor', 'pausado', 'encerrado'))
);

-- Uma campanha tem no máximo uma ficha (isolamento entre produtos).
CREATE UNIQUE INDEX IF NOT EXISTS uq_products_campaign
    ON products(campaign_id) WHERE campaign_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_products_user ON products(user_id, status);

CREATE OR REPLACE FUNCTION products_set_updated_at() RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

DROP TRIGGER IF EXISTS trg_products_updated_at ON products;
CREATE TRIGGER trg_products_updated_at
    BEFORE UPDATE ON products
    FOR EACH ROW EXECUTE FUNCTION products_set_updated_at();

ALTER TABLE products ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "products_owner" ON products;
CREATE POLICY "products_owner" ON products
    FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

-- Reversão (se precisar desfazer):
--   DROP TABLE IF EXISTS products;
--   DROP FUNCTION IF EXISTS products_set_updated_at();
