import { describe, it, expect } from 'vitest';
import { computeAdProfit } from './profit';
import { extractLogzzMoney } from '@/services/logzz/webhook-parse';

const costs = { cost_per_delivered: 5.65, cost_per_frustrated: 4.99 };

describe('lucro real com a comissão da Logzz', () => {
    it('pedido entregue usa o que a Logzz diz que você recebe (caso Michele)', () => {
        const r = computeAdProfit({
            spend: [{ ad_id: 'A', ad_name: 'Macaquinho', campaign_name: null, spend: 30 }],
            contacts: [{ id: 'c1', ad_id: 'A', ad_title: null }],
            orders: [{ contact_id: 'c1', product_id: 'p', status: 'entregue', total_price: 179.99, quantity: 2, logzz_commission: '72.19' }],
            productCost: { p: null },
            costs,
        });
        const a = r.ads[0];
        expect(a).toMatchObject({ revenue: 179.99, received: 72.19, realValue: 1, productCost: 0, shippingCost: 107.8 });
        expect(a.profit).toBe(42.19); // 72,19 − 30 de anúncio
        expect(r.missingCostProducts).toBe(0); // afiliado: custo em branco é normal
    });

    it('produtor com custo na ficha: desconta o custo da comissão', () => {
        const r = computeAdProfit({
            spend: [], contacts: [{ id: 'c1', ad_id: 'A', ad_title: null }],
            orders: [{ contact_id: 'c1', product_id: 'p', status: 'entregue', total_price: 150, quantity: 1, logzz_commission: 110 }],
            productCost: { p: 40 }, costs,
        });
        expect(r.ads[0]).toMatchObject({ received: 70, profit: 70 });
    });

    it('sem a comissão continua a conta antiga; frustrado usa o custo digitado', () => {
        const r = computeAdProfit({
            spend: [], contacts: [{ id: 'c1', ad_id: 'A', ad_title: null }, { id: 'c2', ad_id: 'A', ad_title: null }],
            orders: [
                { contact_id: 'c1', product_id: 'p', status: 'entregue', total_price: 100, quantity: 1 },
                { contact_id: 'c2', product_id: 'p', status: 'frustrado', total_price: 100, quantity: 1, logzz_commission: 40 },
            ],
            productCost: { p: 20 }, costs,
        });
        expect(r.ads[0]).toMatchObject({ received: 74.35, realValue: 0 });
        expect(r.ads[0].profit).toBe(round(100 - 20 - 5.65 - 4.99));
    });

    it('previsto dos pedidos a caminho usa a comissão', () => {
        const r = computeAdProfit({
            spend: [], contacts: [{ id: 'c1', ad_id: 'A', ad_title: null }],
            orders: [{ contact_id: 'c1', product_id: null, status: 'lancado', total_price: 179.99, quantity: 2, logzz_commission: 72.19 }],
            productCost: {}, costs,
        });
        expect(r.ads[0].forecastProfit).toBe(round(0.7 * 72.19 - 0.3 * 4.99));
    });
});

describe('extractLogzzMoney', () => {
    it('lê comissão e taxas do aviso da Logzz', () => {
        expect(extractLogzzMoney({
            commission: '72,19',
            logistic_fees: { total: '23,98', delivery_fee: '18,99', handling_fee: '4,99' },
            financial_fees: { total: '7,60' },
        })).toEqual({ commission: 72.19, logisticFee: 23.98, financialFee: 7.6 });
        expect(extractLogzzMoney({})).toEqual({ commission: null, logisticFee: null, financialFee: null });
    });
});

function round(v: number) { return Math.round(v * 100) / 100; }
