-- Avisos de entrega: números que as IAs passam para a cliente.
-- support_phone: WhatsApp do suporte (a vendedora avisa a cliente na confirmação do pedido).
-- sales_phone: WhatsApp de vendas (o suporte passa para quem quer comprar de novo).
-- Só com números e o 55 na frente. Idempotente.
ALTER TABLE public.delivery_notice_settings ADD COLUMN IF NOT EXISTS support_phone TEXT;
ALTER TABLE public.delivery_notice_settings ADD COLUMN IF NOT EXISTS sales_phone TEXT;

-- Reversão:
--   ALTER TABLE public.delivery_notice_settings DROP COLUMN IF EXISTS support_phone, DROP COLUMN IF EXISTS sales_phone;
