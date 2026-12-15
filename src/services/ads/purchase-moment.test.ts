import { describe, expect, it } from 'vitest';
import { normalizePurchaseMoment, purchaseAllowed } from './purchase-moment';

describe('quando avisar a venda à Meta', () => {
    it('padrão: na entrega', () => {
        expect(normalizePurchaseMoment(undefined)).toBe('entrega');
        expect(normalizePurchaseMoment(null)).toBe('entrega');
        expect(normalizePurchaseMoment('qualquer')).toBe('entrega');
        expect(normalizePurchaseMoment('pedido')).toBe('pedido');
    });

    it('na entrega: o pedido fechado pela IA não avisa; o entregue avisa', () => {
        expect(purchaseAllowed('pedido', 'entrega')).toBe(false);
        expect(purchaseAllowed('entrega', 'entrega')).toBe(true);
    });

    it('no pedido: avisa quando a IA fecha e não avisa de novo na entrega', () => {
        expect(purchaseAllowed('pedido', 'pedido')).toBe(true);
        expect(purchaseAllowed('entrega', 'pedido')).toBe(false);
    });

    it('venda paga por link e venda fechada à mão avisam sempre', () => {
        for (const m of ['pedido', 'entrega'] as const) {
            expect(purchaseAllowed('pago', m)).toBe(true);
            expect(purchaseAllowed('manual', m)).toBe(true);
        }
    });
});
