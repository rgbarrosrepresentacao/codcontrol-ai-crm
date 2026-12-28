-- Etapas do CRM que o dono pode mudar.
-- profiles.crm_stages: nomes, ordem, etapas escondidas e etapas criadas (vazio = padrão).
-- contacts.crm_stage: etapa criada pelo dono onde o contato foi colocado à mão.
-- A IA e as etiquetas (ai_tag) continuam iguais; só quando o cliente compra ou pede para não
-- receber mensagens o contato sai sozinho da etapa criada.
-- Para desfazer:
--   DROP TRIGGER release_crm_stage ON public.contacts;
--   DROP FUNCTION public.release_crm_stage();
--   ALTER TABLE public.contacts DROP COLUMN crm_stage;
--   ALTER TABLE public.profiles DROP COLUMN crm_stages;

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS crm_stages JSONB;
ALTER TABLE public.contacts ADD COLUMN IF NOT EXISTS crm_stage TEXT;

CREATE OR REPLACE FUNCTION public.release_crm_stage() RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    NEW.crm_stage := NULL;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.release_crm_stage() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER release_crm_stage BEFORE UPDATE OF ai_tag ON public.contacts
    FOR EACH ROW
    WHEN (OLD.crm_stage IS NOT NULL
          AND NEW.ai_tag IS DISTINCT FROM OLD.ai_tag
          AND NEW.ai_tag IN ('COMPRADOR', 'PEDIDO_FECHADO', 'FECHADO', 'OPT_OUT'))
    EXECUTE FUNCTION public.release_crm_stage();
