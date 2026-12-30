-- ════════════════════════════════════════════════════════════════════
-- Disparo para clientes (item 8), só pelo número oficial (API da Meta).
-- 1) broadcasts: cada disparo (texto aprovado, filtro e situação).
-- 2) broadcast_recipients: quem recebe (só o id do contato, nunca o telefone).
-- 3) broadcast_audience(): quem já mandou mensagem para a loja.
-- Idempotente. Escrita só pelo servidor; o dono só lê o que é dele.
-- Não mexe no disparo do painel Admin (tabelas blast_*).
-- ════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.broadcasts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    instance_id UUID REFERENCES public.whatsapp_instances(id) ON DELETE SET NULL,
    template_name TEXT NOT NULL,
    template_language TEXT NOT NULL DEFAULT 'pt_BR',
    body TEXT NOT NULL,
    footer TEXT,
    audience JSONB NOT NULL DEFAULT '{}'::jsonb,
    status TEXT NOT NULL DEFAULT 'enviando' CHECK (status IN ('enviando', 'pausado', 'concluido', 'cancelado')),
    detail TEXT,
    total INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at TIMESTAMPTZ
);
-- Um disparo em andamento por conta.
CREATE UNIQUE INDEX IF NOT EXISTS uq_broadcasts_one_active ON public.broadcasts(user_id) WHERE status IN ('enviando', 'pausado');
CREATE INDEX IF NOT EXISTS idx_broadcasts_user ON public.broadcasts(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.broadcast_recipients (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    broadcast_id UUID NOT NULL REFERENCES public.broadcasts(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'enviando', 'enviado', 'falhou', 'pulado')),
    detail TEXT,
    message_id TEXT,
    claimed_at TIMESTAMPTZ,
    sent_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_broadcast_recipient UNIQUE (broadcast_id, contact_id)
);
CREATE INDEX IF NOT EXISTS idx_broadcast_recipients_queue ON public.broadcast_recipients(broadcast_id, status);
CREATE INDEX IF NOT EXISTS idx_broadcast_recipients_day ON public.broadcast_recipients(user_id, sent_at DESC) WHERE status = 'enviado';
CREATE INDEX IF NOT EXISTS idx_broadcast_recipients_contact ON public.broadcast_recipients(contact_id, sent_at DESC) WHERE status = 'enviado';

ALTER TABLE public.broadcasts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.broadcast_recipients ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.broadcasts, public.broadcast_recipients FROM anon, authenticated;
GRANT SELECT ON public.broadcasts, public.broadcast_recipients TO authenticated;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'broadcasts' AND policyname = 'Owner reads own broadcasts') THEN
        CREATE POLICY "Owner reads own broadcasts" ON public.broadcasts FOR SELECT USING (user_id = auth.uid());
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'broadcast_recipients' AND policyname = 'Owner reads own broadcast recipients') THEN
        CREATE POLICY "Owner reads own broadcast recipients" ON public.broadcast_recipients FOR SELECT USING (user_id = auth.uid());
    END IF;
END $$;

-- Quem já mandou mensagem para a loja, com o que o filtro precisa. Só o servidor usa.
CREATE OR REPLACE FUNCTION public.broadcast_audience(p_user UUID)
RETURNS TABLE (
    contact_id UUID, whatsapp_id TEXT, phone TEXT, name TEXT, ai_tag TEXT, crm_stage TEXT,
    last_inbound TIMESTAMPTZ, bought BOOLEAN, open_order BOOLEAN, last_broadcast TIMESTAMPTZ
)
LANGUAGE sql STABLE SET search_path = public AS $$
    SELECT c.id, c.whatsapp_id::text, c.phone::text, COALESCE(c.name, c.push_name)::text, c.ai_tag::text, c.crm_stage,
           i.last_inbound,
           EXISTS (SELECT 1 FROM orders o WHERE o.user_id = p_user AND o.contact_id = c.id AND o.status IN ('entregue', 'pago')),
           EXISTS (SELECT 1 FROM orders o WHERE o.user_id = p_user AND o.contact_id = c.id AND o.status IN ('lancar', 'lancado', 'aguardando_pagamento')),
           (SELECT max(r.sent_at) FROM broadcast_recipients r WHERE r.user_id = p_user AND r.contact_id = c.id AND r.status = 'enviado')
    FROM contacts c
    JOIN (
        SELECT m.contact_id, max(m.created_at) AS last_inbound
        FROM messages m
        WHERE m.user_id = p_user AND m.from_me = false
        GROUP BY m.contact_id
    ) i ON i.contact_id = c.id
    WHERE c.user_id = p_user
$$;
REVOKE ALL ON FUNCTION public.broadcast_audience(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.broadcast_audience(UUID) TO service_role;

-- Reversão:
--   DROP FUNCTION IF EXISTS public.broadcast_audience(UUID);
--   DROP TABLE IF EXISTS public.broadcast_recipients;
--   DROP TABLE IF EXISTS public.broadcasts;
