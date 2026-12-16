import { describe, it, expect } from 'vitest';
import { orderBlockReason } from './guards';

const now = new Date('2026-12-16T12:00:00Z');
describe('lembrete de venda x pedido da cliente', () => {
    it('pedido em andamento bloqueia', () => {
        expect(orderBlockReason([{ status: 'lancado', created_at: '2026-12-15T10:00:00Z' }], now)).toContain('pedido em andamento');
        expect(orderBlockReason([{ status: 'lancar' }], now)).toContain('pedido em andamento');
    });
    it('entregue ou pago há pouco bloqueia; há muito tempo, não', () => {
        expect(orderBlockReason([{ status: 'entregue', updated_at: '2026-12-10T10:00:00Z' }], now)).toContain('comprou há pouco');
        expect(orderBlockReason([{ status: 'pago', updated_at: '2026-10-01T10:00:00Z' }], now)).toBeNull();
    });
    it('frustrado, cancelado ou sem pedido: pode receber lembrete', () => {
        expect(orderBlockReason([{ status: 'frustrado' }, { status: 'cancelado' }], now)).toBeNull();
        expect(orderBlockReason([], now)).toBeNull();
    });
});
