import { describe, it, expect } from 'vitest';
import { computeAdProfit, periodRange, spDayStartIso, NO_AD, DEFAULT_DELIVERY_RATE } from './profit';
import { normalizeAccountId, explainMetaError } from './meta-ads';

const costs = { cost_per_delivered: 20, cost_per_frustrated: 10 };

describe('lucro por anúncio', () => {
    it('junta gasto, clientes e pedidos de cada anúncio', () => {
        const r = computeAdProfit({
            spend: [
                { ad_id: 'A', ad_name: 'Body preto', campaign_name: 'Campanha 1', spend: 30 },
                { ad_id: 'A', ad_name: 'Body preto', campaign_name: 'Campanha 1', spend: 20 },
                { ad_id: 'B', ad_name: 'Body bege', campaign_name: null, spend: 40 },
            ],
            contacts: [
                { id: 'c1', ad_id: 'A', ad_title: null },
                { id: 'c2', ad_id: 'A', ad_title: null },
                { id: 'c3', ad_id: 'B', ad_title: null },
            ],
            orders: [
                { contact_id: 'c1', product_id: 'p', status: 'entregue', total_price: 120, quantity: 1 },
                { contact_id: 'c2', product_id: 'p', status: 'frustrado', total_price: 120, quantity: 1 },
                { contact_id: 'c3', product_id: 'p', status: 'cancelado', total_price: 120, quantity: 1 },
            ],
            productCost: { p: 30 },
            costs,
        });
        const a = r.ads.find(x => x.ad_id === 'A')!;
        expect(a).toMatchObject({ name: 'Body preto', spend: 50, conversations: 2, orders: 2, delivered: 1, frustrated: 1, revenue: 120, productCost: 30, shippingCost: 30 });
        expect(a.profit).toBe(120 - 30 - 30 - 50);
        expect(a.costPerConversation).toBe(25);
        expect(a.costPerOrder).toBe(25);
        const b = r.ads.find(x => x.ad_id === 'B')!;
        expect(b).toMatchObject({ orders: 0, profit: -40, costPerOrder: null }); // cancelado não conta
        expect(r.totals.spend).toBe(90);
        expect(r.totals.profit).toBe(10 - 40);
    });

    it('venda por link: paga conta como recebida (só a taxa da plataforma); aguardando pagamento não conta', () => {
        const r = computeAdProfit({
            spend: [{ ad_id: 'A', ad_name: 'Curso', campaign_name: null, spend: 30 }],
            contacts: [{ id: 'c1', ad_id: 'A', ad_title: null }, { id: 'c2', ad_id: 'A', ad_title: null }],
            orders: [
                { contact_id: 'c1', product_id: null, status: 'pago', total_price: 97, quantity: 1, payment_fee: 8.91 },
                { contact_id: 'c2', product_id: null, status: 'aguardando_pagamento', total_price: 97, quantity: 1 },
            ],
            productCost: {},
            costs,
        });
        const a = r.ads[0];
        expect(a).toMatchObject({ orders: 1, delivered: 1, pending: 0, revenue: 97, shippingCost: 8.91 });
        expect(a.profit).toBe(58.09);
        expect(a.forecastProfit).toBe(58.09);
    });

    it('pedido a caminho entra só no previsto, com a taxa de entrega da conta', () => {
        const r = computeAdProfit({
            spend: [{ ad_id: 'A', ad_name: 'X', campaign_name: null, spend: 10 }],
            contacts: [{ id: 'c1', ad_id: 'A', ad_title: null }],
            orders: [{ contact_id: 'c1', product_id: 'p', status: 'lancado', total_price: 100, quantity: 1 }],
            productCost: { p: 30 },
            costs,
            historicalDelivery: { delivered: 8, frustrated: 2 }, // 80%
        });
        const a = r.ads[0];
        expect(a.profit).toBe(-10);
        expect(a.pending).toBe(1);
        // 0,8 x (100 - 30 - 20) - 0,2 x 10 = 38
        expect(a.forecastProfit).toBe(-10 + 38);
        expect(r.totals.forecastProfit).toBe(28);
        expect(r.deliveryRate).toBe(0.8);
        expect(r.deliveryRateFromHistory).toBe(true);
    });

    it('sem histórico usa 70% e avisa produto sem custo', () => {
        const r = computeAdProfit({
            spend: [],
            contacts: [{ id: 'c1', ad_id: null, ad_title: null }],
            orders: [{ contact_id: 'c1', product_id: 'sem-custo', status: 'entregue', total_price: 50, quantity: 2 }],
            productCost: { 'sem-custo': null },
            costs: { cost_per_delivered: 0, cost_per_frustrated: 0 },
            historicalDelivery: { delivered: 1, frustrated: 1 },
        });
        expect(r.deliveryRate).toBe(DEFAULT_DELIVERY_RATE);
        expect(r.deliveryRateFromHistory).toBe(false);
        expect(r.missingCostProducts).toBe(1);
        expect(r.ads[0]).toMatchObject({ ad_id: NO_AD, name: 'Sem anúncio (direto)', revenue: 50, roas: null });
    });

    it('anúncio sem gasto ainda usa o título que veio na mensagem; "sem anúncio" vai para o fim', () => {
        const r = computeAdProfit({
            spend: [{ ad_id: 'Z', ad_name: 'Pequeno', campaign_name: null, spend: 1 }],
            contacts: [{ id: 'c0', ad_id: null, ad_title: null }, { id: 'c1', ad_id: 'Y', ad_title: 'Quero saber mais' }],
            orders: [],
            productCost: {},
            costs,
        });
        expect(r.ads.map(a => a.ad_id)).toEqual(['Z', 'Y', NO_AD]);
        expect(r.ads[1].name).toBe('Quero saber mais');
    });

    it('período no fuso de São Paulo', () => {
        const now = new Date('2026-12-09T02:00:00Z'); // 23h do dia 8 em SP
        expect(periodRange('hoje', now)).toEqual({ from: '2026-12-08', to: '2026-12-08', days: 1 });
        expect(periodRange('7d', now).from).toBe('2026-12-02');
        expect(periodRange('qualquer', now).days).toBe(7);
        expect(spDayStartIso('2026-12-08')).toBe('2026-12-08T03:00:00.000Z');
    });

    it('conta de anúncio aceita "act_" e recusa lixo; erro da Meta em português', () => {
        expect(normalizeAccountId('act_1746902220001067')).toBe('1746902220001067');
        expect(normalizeAccountId('abc')).toBeNull();
        expect(explainMetaError({ code: 190 }, 'x')).toContain('venceu');
        expect(explainMetaError({ code: 200 }, 'ler o gasto')).toContain('ads_read');
    });
});

describe('conjunto de dados do WhatsApp', () => {
    it('lê o id na lista ou sozinho', async () => {
        const { datasetIdsFrom } = await import('./meta-ads');
        expect(datasetIdsFrom({ data: [{ id: '111' }, { dataset_id: '222' }] })).toEqual(['111', '222']);
        expect(datasetIdsFrom({ id: '333' })).toEqual(['333']);
        expect(datasetIdsFrom(null)).toEqual([]);
        expect(datasetIdsFrom({ data: [] })).toEqual([]);
    });
});
