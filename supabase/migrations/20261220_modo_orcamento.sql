-- Modo "Orçamento / atendimento" (gráfica, serviço, clínica, loja física...).
-- sale_mode passa a aceitar 'orcamento' (a coluna é texto livre, sem trava).
-- quote_questions: o que a IA pergunta antes de passar o pedido de orçamento ao dono.
alter table public.products add column if not exists quote_questions text;
comment on column public.products.quote_questions is 'Modo orçamento: o que a IA pergunta antes de mandar o "Pedido de orçamento" ao dono.';

-- "Como você vende?" (pergunta do início): entrega (Logzz/COD), link (Kiwify, Hotmart...) ou orcamento (serviço/loja).
-- Vazio = ainda não respondeu. Serve para mostrar a tela certa e já abrir o produto no modo certo.
alter table public.profiles add column if not exists business_type text
    check (business_type is null or business_type in ('entrega', 'link', 'orcamento'));
