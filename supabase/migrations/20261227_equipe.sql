-- Equipe: atendentes com login próprio para responder os clientes da conta do dono.
-- O atendente só LÊ o atendimento (conversas, mensagens, contatos, respostas prontas) e usa a
-- agenda. Não vê WhatsApps (chaves), campanhas, produtos, pedidos, perfil nem cobranças.
-- Para desfazer:
--   DROP POLICY "Atendente lê conversas" ON public.conversations;
--   DROP POLICY "Atendente lê mensagens" ON public.messages;
--   DROP POLICY "Atendente lê contatos" ON public.contacts;
--   DROP POLICY "Atendente lê respostas prontas" ON public.quick_replies;
--   DROP POLICY "Atendente vê a agenda" ON public.appointments;
--   DROP POLICY "Atendente marca horário" ON public.appointments;
--   DROP POLICY "Atendente muda horário" ON public.appointments;
--   DROP POLICY "Atendente vê o funcionamento" ON public.agenda_settings;
--   DROP TRIGGER keep_appointment_owner ON public.appointments;
--   DROP FUNCTION public.keep_appointment_owner();
--   DROP TABLE public.team_members;
--   ALTER TABLE public.conversations DROP COLUMN assigned_to, DROP COLUMN assigned_name;

CREATE TABLE IF NOT EXISTS public.team_members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    -- vazio enquanto o convite não foi aceito; cada login atende um só dono
    member_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
    email TEXT,
    invite_token_hash TEXT UNIQUE,
    invite_expires_at TIMESTAMPTZ,
    accepted_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (member_id IS NULL OR member_id <> owner_id)
);
CREATE INDEX IF NOT EXISTS team_members_owner ON public.team_members (owner_id);

-- Só leitura para quem está logado; criar, mudar e apagar é só pelo servidor.
ALTER TABLE public.team_members ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.team_members FROM anon, authenticated;
GRANT SELECT ON public.team_members TO authenticated;
GRANT ALL ON public.team_members TO service_role;
CREATE POLICY "Dono vê a equipe" ON public.team_members FOR SELECT TO authenticated
    USING (owner_id = (SELECT auth.uid()));
CREATE POLICY "Atendente vê o próprio vínculo" ON public.team_members FOR SELECT TO authenticated
    USING (member_id = (SELECT auth.uid()));

-- Quem está atendendo cada conversa (só aparece enquanto a IA está pausada).
ALTER TABLE public.conversations
    ADD COLUMN IF NOT EXISTS assigned_to UUID,
    ADD COLUMN IF NOT EXISTS assigned_name TEXT;

CREATE POLICY "Atendente lê conversas" ON public.conversations FOR SELECT TO authenticated
    USING (user_id IN (SELECT t.owner_id FROM public.team_members t WHERE t.member_id = (SELECT auth.uid())));
CREATE POLICY "Atendente lê mensagens" ON public.messages FOR SELECT TO authenticated
    USING (user_id IN (SELECT t.owner_id FROM public.team_members t WHERE t.member_id = (SELECT auth.uid())));
CREATE POLICY "Atendente lê contatos" ON public.contacts FOR SELECT TO authenticated
    USING (user_id IN (SELECT t.owner_id FROM public.team_members t WHERE t.member_id = (SELECT auth.uid())));
CREATE POLICY "Atendente lê respostas prontas" ON public.quick_replies FOR SELECT TO authenticated
    USING (user_id IN (SELECT t.owner_id FROM public.team_members t WHERE t.member_id = (SELECT auth.uid())));

CREATE POLICY "Atendente vê a agenda" ON public.appointments FOR SELECT TO authenticated
    USING (user_id IN (SELECT t.owner_id FROM public.team_members t WHERE t.member_id = (SELECT auth.uid())));
CREATE POLICY "Atendente marca horário" ON public.appointments FOR INSERT TO authenticated
    WITH CHECK (user_id IN (SELECT t.owner_id FROM public.team_members t WHERE t.member_id = (SELECT auth.uid())));
CREATE POLICY "Atendente muda horário" ON public.appointments FOR UPDATE TO authenticated
    USING (user_id IN (SELECT t.owner_id FROM public.team_members t WHERE t.member_id = (SELECT auth.uid())))
    WITH CHECK (user_id IN (SELECT t.owner_id FROM public.team_members t WHERE t.member_id = (SELECT auth.uid())));
CREATE POLICY "Atendente vê o funcionamento" ON public.agenda_settings FOR SELECT TO authenticated
    USING (user_id IN (SELECT t.owner_id FROM public.team_members t WHERE t.member_id = (SELECT auth.uid())));

-- Um horário nunca muda de conta (sem isso o atendente poderia "puxar" o horário para si).
CREATE OR REPLACE FUNCTION public.keep_appointment_owner() RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
        RAISE EXCEPTION 'A conta do horário não pode mudar.';
    END IF;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.keep_appointment_owner() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER keep_appointment_owner BEFORE UPDATE OF user_id ON public.appointments
    FOR EACH ROW EXECUTE FUNCTION public.keep_appointment_owner();
