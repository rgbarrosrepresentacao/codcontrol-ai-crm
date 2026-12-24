-- Venda por link: o pedido pode ficar "aguardando_pagamento" ou "pago".
-- A regra antiga (20261206_orders.sql) só aceitava os status de entrega, e o aviso
-- da Kiwify/Hotmart/Cakto/Eduzz/Ticto dava erro ao gravar o pedido.
alter table public.orders drop constraint if exists chk_orders_status;
alter table public.orders add constraint chk_orders_status
    check (status in ('lancar', 'lancado', 'entregue', 'frustrado', 'aguardando_pagamento', 'pago', 'cancelado'));
