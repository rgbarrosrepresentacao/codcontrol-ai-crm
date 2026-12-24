-- Modo "Do meu jeito" ('livre'): Correios, paga depois, retirada no local...
-- A IA segue as instruções e a ficha do dono. products.sale_mode e orders.sale_type são
-- texto livre (sem trava); só "Como você vende?" (profiles.business_type) precisa aceitar o novo valor.
alter table public.profiles drop constraint if exists profiles_business_type_check;
alter table public.profiles add constraint profiles_business_type_check
    check (business_type is null or business_type in ('entrega', 'link', 'orcamento', 'livre'));
