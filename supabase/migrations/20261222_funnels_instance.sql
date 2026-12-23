-- Número de WhatsApp em que o funil dispara. Vazio = todos os números (como era antes).
-- Sem chave estrangeira de propósito: se o número for removido, o funil não passa a disparar nos outros.
ALTER TABLE public.funnels ADD COLUMN IF NOT EXISTS instance_id uuid;
