-- Agenda: a IA marca, remarca e desmarca horários. Começa DESLIGADA em todas as contas e não
-- muda nenhuma tabela que já existe. Para desfazer:
--   DROP FUNCTION public.agenda_marcar(UUID, UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, INT, UUID);
--   DROP TABLE public.appointments, public.agenda_settings;

CREATE TABLE IF NOT EXISTS public.agenda_settings (
    user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
    enabled BOOLEAN NOT NULL DEFAULT false,
    -- {"1": [["09:00","12:00"],["14:00","19:00"]]} — "0" é domingo
    hours JSONB NOT NULL DEFAULT '{}'::jsonb,
    services JSONB NOT NULL DEFAULT '[]'::jsonb,
    slot_minutes INT NOT NULL DEFAULT 30 CHECK (slot_minutes BETWEEN 5 AND 240),
    capacity INT NOT NULL DEFAULT 1 CHECK (capacity BETWEEN 1 AND 50),
    min_notice_minutes INT NOT NULL DEFAULT 60 CHECK (min_notice_minutes BETWEEN 0 AND 10080),
    max_days_ahead INT NOT NULL DEFAULT 30 CHECK (max_days_ahead BETWEEN 1 AND 180),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.appointments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
    customer_name TEXT,
    phone TEXT,
    service TEXT,
    starts_at TIMESTAMPTZ NOT NULL,
    ends_at TIMESTAMPTZ NOT NULL CHECK (ends_at > starts_at),
    status TEXT NOT NULL DEFAULT 'marcado' CHECK (status IN ('marcado', 'concluido', 'faltou', 'cancelado', 'bloqueado')),
    source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('ia', 'manual')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS appointments_user_start ON public.appointments (user_id, starts_at);
CREATE INDEX IF NOT EXISTS appointments_contact ON public.appointments (contact_id, starts_at) WHERE contact_id IS NOT NULL;

-- Cada conta só vê e muda o que é dela (o servidor, com a chave de serviço, passa direto).
ALTER TABLE public.agenda_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users manage own agenda settings" ON public.agenda_settings FOR ALL
    USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "Users manage own appointments" ON public.appointments FOR ALL
    USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);
-- Sem login não acessa nada; logado passa pelas regras acima.
REVOKE ALL ON public.agenda_settings, public.appointments FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.agenda_settings, public.appointments TO authenticated, service_role;

-- Marcar sem deixar dois no mesmo horário: trava a agenda da conta enquanto confere e grava.
-- Devolve o id, ou NULL quando o horário não está mais livre. Só o servidor pode chamar.
CREATE OR REPLACE FUNCTION public.agenda_marcar(
    p_user_id UUID, p_contact_id UUID, p_customer_name TEXT, p_phone TEXT, p_service TEXT,
    p_starts TIMESTAMPTZ, p_ends TIMESTAMPTZ, p_capacity INT, p_replace UUID DEFAULT NULL
) RETURNS UUID
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    v_id UUID;
    v_busy INT;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended('agenda:' || p_user_id::text, 0));

    IF EXISTS (SELECT 1 FROM appointments
                WHERE user_id = p_user_id AND status = 'bloqueado'
                  AND starts_at < p_ends AND ends_at > p_starts) THEN
        RETURN NULL;
    END IF;

    -- Maior número de atendimentos ao mesmo tempo dentro do intervalo pedido.
    SELECT COALESCE(MAX(x.n), 0) INTO v_busy FROM (
        SELECT (SELECT count(*) FROM appointments b
                 WHERE b.user_id = p_user_id AND b.status IN ('marcado', 'concluido', 'faltou')
                   AND b.id IS DISTINCT FROM p_replace
                   AND b.starts_at <= t.ponto AND b.ends_at > t.ponto) AS n
          FROM (SELECT p_starts AS ponto
                 UNION
                SELECT starts_at FROM appointments
                 WHERE user_id = p_user_id AND status IN ('marcado', 'concluido', 'faltou')
                   AND id IS DISTINCT FROM p_replace
                   AND starts_at > p_starts AND starts_at < p_ends) t
    ) x;
    IF v_busy >= p_capacity THEN
        RETURN NULL;
    END IF;

    IF p_replace IS NOT NULL THEN
        UPDATE appointments SET status = 'cancelado', updated_at = now()
         WHERE id = p_replace AND user_id = p_user_id;
    END IF;

    INSERT INTO appointments (user_id, contact_id, customer_name, phone, service, starts_at, ends_at, source)
    VALUES (p_user_id, p_contact_id, p_customer_name, p_phone, p_service, p_starts, p_ends, 'ia')
    RETURNING id INTO v_id;
    RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.agenda_marcar(UUID, UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, INT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agenda_marcar(UUID, UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, INT, UUID) TO service_role;
