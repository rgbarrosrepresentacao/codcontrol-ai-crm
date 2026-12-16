/**
 * Lucro por anúncio: junta o gasto de cada anúncio (Meta) com as clientes que
 * vieram dele (contacts.origin_ad) e os pedidos dessas clientes.
 *
 * Conta só o que já se sabe:
 *  - faturamento e custo do produto só dos pedidos ENTREGUES;
 *  - pedido frustrado custa o "custo por frustrado";
 *  - pedido ainda a caminho (lancar/lancado) entra só no "lucro previsto",
 *    usando a taxa de entrega que a própria conta já teve (ou 70% sem histórico);
 *  - quando a Logzz informa a comissão do pedido (o que o dono recebe), ela vale
 *    no lugar da conta "preço - custo do produto - custo por entregue". Custo do
 *    produto só é descontado se estiver na ficha (afiliado não tem custo).
 * Função pura (sem banco), para dar para testar com números.
 */

export const DEFAULT_DELIVERY_RATE = 0.7;
export const NO_AD = 'sem_anuncio';

export interface SpendRow { ad_id: string; ad_name: string | null; campaign_name: string | null; spend: number }
export interface AdContact { id: string; ad_id: string | null; ad_title: string | null }
export interface ProfitOrder {
    contact_id: string | null;
    product_id: string | null;
    status: string;              // lancar | lancado | entregue | frustrado | aguardando_pagamento | pago | cancelado
    total_price: number | null;
    quantity: number | null;
    /** Venda por link: taxa da plataforma (Kiwify, Hotmart...). */
    payment_fee?: number | null;
    /** Quanto o dono recebe por este pedido, segundo a Logzz (já sem as taxas dela). */
    logzz_commission?: number | string | null;
}
export interface ProfitCosts { cost_per_delivered: number; cost_per_frustrated: number }

export interface AdProfit {
    ad_id: string;
    name: string;
    campaign: string | null;
    spend: number;
    conversations: number;
    orders: number;          // sem cancelados
    delivered: number;
    frustrated: number;
    pending: number;         // lancar + lancado
    revenue: number;         // só entregues
    productCost: number;     // só entregues
    shippingCost: number;    // entregues x custo (ou taxas e repasses da Logzz) + frustrados x custo
    received: number;        // o que o dono recebe dos entregues/pagos (antes do anúncio e dos frustrados)
    realValue: number;       // entregues com o valor real informado pela Logzz
    profit: number;          // revenue - productCost - shippingCost - spend
    forecastProfit: number;  // profit + o que os pendentes devem render
    costPerConversation: number | null;
    costPerOrder: number | null;
    roas: number | null;     // faturamento / gasto
}

export interface ProfitReport {
    ads: AdProfit[];
    totals: Omit<AdProfit, 'ad_id' | 'name' | 'campaign'>;
    deliveryRate: number;
    deliveryRateFromHistory: boolean;
    missingCostProducts: number; // produtos vendidos sem custo cadastrado
}

const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0);
const round2 = (v: number) => Math.round(v * 100) / 100;

function emptyAd(ad_id: string, name: string, campaign: string | null): AdProfit {
    return {
        ad_id, name, campaign, spend: 0, conversations: 0, orders: 0, delivered: 0, frustrated: 0, pending: 0,
        revenue: 0, productCost: 0, shippingCost: 0, received: 0, realValue: 0, profit: 0, forecastProfit: 0,
        costPerConversation: null, costPerOrder: null, roas: null,
    };
}

export function computeAdProfit(input: {
    spend: SpendRow[];
    contacts: AdContact[];
    orders: ProfitOrder[];
    productCost: Record<string, number | null>; // product_id -> custo unitário
    costs: ProfitCosts;
    /** Taxa de entrega da conta (entregues / (entregues + frustrados)) num período maior. */
    historicalDelivery?: { delivered: number; frustrated: number };
}): ProfitReport {
    const ads = new Map<string, AdProfit>();
    const get = (id: string, name?: string | null, campaign?: string | null) => {
        let ad = ads.get(id);
        if (!ad) {
            ad = emptyAd(id, name || (id === NO_AD ? 'Sem anúncio (direto)' : `Anúncio ${id}`), campaign || null);
            ads.set(id, ad);
        }
        if (name && ad.name.startsWith('Anúncio ')) ad.name = name;
        return ad;
    };

    for (const row of input.spend) {
        const ad = get(row.ad_id, row.ad_name, row.campaign_name);
        ad.spend += n(row.spend);
        if (row.campaign_name && !ad.campaign) ad.campaign = row.campaign_name;
    }

    const adOfContact = new Map<string, string>();
    for (const c of input.contacts) {
        const id = c.ad_id || NO_AD;
        adOfContact.set(c.id, id);
        get(id, c.ad_title).conversations += 1;
    }

    const hist = input.historicalDelivery;
    const histTotal = hist ? hist.delivered + hist.frustrated : 0;
    const deliveryRate = histTotal >= 5 ? hist!.delivered / histTotal : DEFAULT_DELIVERY_RATE;

    const missing = new Set<string>();
    const pendingForecast = new Map<string, number>(); // o que os pedidos a caminho devem render
    for (const o of input.orders) {
        // Pix/boleto gerado e não pago ainda não é venda.
        if (!o.contact_id || o.status === 'cancelado' || o.status === 'aguardando_pagamento') continue;
        const adId = adOfContact.get(o.contact_id);
        if (!adId) continue;
        const ad = get(adId);
        const price = n(o.total_price);
        const unitCost = o.product_id ? input.productCost[o.product_id] : null;
        const commission = o.logzz_commission === null || o.logzz_commission === undefined || o.logzz_commission === '' ? null : n(o.logzz_commission);
        // Com a comissão da Logzz, custo em branco é normal (afiliado não tem custo de produto).
        if (o.product_id && commission === null && (unitCost === null || unitCost === undefined)) missing.add(o.product_id);
        const productCost = n(unitCost) * Math.max(1, n(o.quantity) || 1);
        ad.orders += 1;
        if (o.status === 'pago') {
            // Venda paga pelo link: dinheiro garantido, sem frete; desconta a taxa da plataforma.
            ad.delivered += 1;
            ad.revenue += price;
            ad.productCost += productCost;
            ad.shippingCost += n(o.payment_fee);
            ad.received += price - productCost - n(o.payment_fee);
        } else if (o.status === 'entregue') {
            ad.delivered += 1;
            ad.revenue += price;
            ad.productCost += productCost;
            if (commission !== null) {
                // Valor real da Logzz: o que fica com ela (taxas e repasses) entra como custo.
                ad.shippingCost += Math.max(0, price - commission);
                ad.received += commission - productCost;
                ad.realValue += 1;
            } else {
                ad.shippingCost += input.costs.cost_per_delivered;
                ad.received += price - productCost - input.costs.cost_per_delivered;
            }
        } else if (o.status === 'frustrado') {
            ad.frustrated += 1;
            ad.shippingCost += input.costs.cost_per_frustrated;
        } else {
            ad.pending += 1;
            // O que um pedido a caminho deve render, na média.
            const net = commission !== null ? commission - productCost : price - productCost - input.costs.cost_per_delivered;
            const expected = deliveryRate * net - (1 - deliveryRate) * input.costs.cost_per_frustrated;
            pendingForecast.set(adId, (pendingForecast.get(adId) || 0) + expected);
        }
    }

    const finish = (ad: AdProfit, pending: number) => {
        ad.profit = ad.revenue - ad.productCost - ad.shippingCost - ad.spend;
        ad.forecastProfit = ad.profit + pending;
        ad.costPerConversation = ad.conversations > 0 && ad.spend > 0 ? round2(ad.spend / ad.conversations) : null;
        ad.costPerOrder = ad.orders > 0 && ad.spend > 0 ? round2(ad.spend / ad.orders) : null;
        ad.roas = ad.spend > 0 ? round2(ad.revenue / ad.spend) : null;
        for (const k of ['spend', 'revenue', 'productCost', 'shippingCost', 'received', 'profit', 'forecastProfit'] as const) ad[k] = round2(ad[k]);
        return ad;
    };

    const list = [...ads.values()].map(ad => finish(ad, pendingForecast.get(ad.ad_id) || 0)).sort((a, b) => {
        if (a.ad_id === NO_AD) return 1;
        if (b.ad_id === NO_AD) return -1;
        return b.spend - a.spend || b.orders - a.orders;
    });

    const summed = list.reduce((t, a) => {
        for (const k of ['spend', 'conversations', 'orders', 'delivered', 'frustrated', 'pending', 'revenue', 'productCost', 'shippingCost', 'received', 'realValue'] as const) t[k] += a[k];
        return t;
    }, emptyAd('total', 'Total', null));
    const totals = finish(summed, [...pendingForecast.values()].reduce((a, b) => a + b, 0));
    const { ad_id: _id, name: _name, campaign: _campaign, ...totalsOnly } = totals;
    void _id; void _name; void _campaign;

    return { ads: list, totals: totalsOnly, deliveryRate: round2(deliveryRate), deliveryRateFromHistory: histTotal >= 5, missingCostProducts: missing.size };
}

/** Dia (AAAA-MM-DD) no fuso de São Paulo. */
export function spDay(d: Date): string {
    return d.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
}

/** Período pedido na tela: hoje, 7 ou 30 dias (contando hoje), no fuso de São Paulo. */
export function periodRange(period: string, now: Date = new Date()): { from: string; to: string; days: number } {
    const days = period === 'hoje' ? 1 : period === '30d' ? 30 : 7;
    const to = spDay(now);
    const from = spDay(new Date(now.getTime() - (days - 1) * 86_400_000));
    return { from, to, days };
}

/** Começo do dia de São Paulo (AAAA-MM-DD) em ISO UTC. SP é UTC-3 o ano todo. */
export function spDayStartIso(day: string): string {
    return new Date(`${day}T00:00:00-03:00`).toISOString();
}
