-- ════════════════════════════════════════════════════════════════════
-- Disparo para clientes: lista própria e números bloqueados pelo dono.
-- 1) broadcast_recipients.phone/name: número da lista que ainda não é contato.
--    Some da linha assim que a mensagem sai (ou não sai).
-- 2) broadcast_blocked: números que o dono não quer no disparo.
-- Idempotente. Escrita só pelo servidor; o dono só lê o que é dele.
-- ════════════════════════════════════════════════════════════════════

ALTER TABLE public.broadcast_recipients ADD COLUMN IF NOT EXISTS phone TEXT;
ALTER TABLE public.broadcast_recipients ADD COLUMN IF NOT EXISTS name TEXT;

CREATE TABLE IF NOT EXISTS public.broadcast_blocked (
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    phone_key TEXT NOT NULL,
    phone TEXT NOT NULL,
    name TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, phone_key)
);

ALTER TABLE public.broadcast_blocked ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.broadcast_blocked FROM anon, authenticated;
GRANT SELECT ON public.broadcast_blocked TO authenticated;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'broadcast_blocked' AND policyname = 'Owner reads own blocked numbers') THEN
        CREATE POLICY "Owner reads own blocked numbers" ON public.broadcast_blocked FOR SELECT USING (user_id = auth.uid());
    END IF;
END $$;

-- Reversão:
--   DROP TABLE IF EXISTS public.broadcast_blocked;
--   ALTER TABLE public.broadcast_recipients DROP COLUMN IF EXISTS phone, DROP COLUMN IF EXISTS name;
