import { describe, it, expect } from 'vitest';
import { recentOrderContext, type RecentOrder } from './delivery-chat';

const base: RecentOrder = {
    id: 'o1', status: 'lancar', product_name: 'Kit 2 Macaquinhos', variation: 'G-Preto, G-Bege', quantity: 2,
    total_price: 179.99, delivery_date: null, logzz_status: null, created_at: '2026-12-15T19:12:00Z', paid_at: null,
};

describe('recentOrderContext', () => {
    it('a lançar: dados do pedido e nada de inventar o dia', () => {
        const t = recentOrderContext(base);
        expect(t).toContain('Kit 2 Macaquinhos — G-Preto, G-Bege (2 unidades)');
        expect(t).toContain('R$');
        expect(t).toContain('ainda vai ser enviado para a transportadora');
        expect(t).toContain('Nunca invente o dia');
    });
    it('entregue: diz o dia e chama uma pessoa se não recebeu', () => {
        const t = recentOrderContext({ ...base, status: 'entregue', delivery_date: '2026-12-16' });
        expect(t).toContain('ENTREGUE (quarta-feira, 16/12)');
        expect(t).toContain('[CHAMAR_PESSOA');
    });
    it('cancelado e venda por link', () => {
        expect(recentOrderContext({ ...base, status: 'cancelado' })).toContain('CANCELADO');
        const waiting = recentOrderContext({ ...base, status: 'aguardando_pagamento' });
        expect(waiting).toContain('AINDA NÃO foi confirmado');
        expect(waiting).toContain('Nunca diga que já está pago');
        expect(recentOrderContext({ ...base, status: 'pago', paid_at: '2026-12-15T15:00:00Z' })).toContain('PAGO (terça-feira, 15/12)');
    });
});
