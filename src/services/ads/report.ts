/**
 * Monta o relatório "Lucro por anúncio" de um período, lendo o banco.
 * Clientes contam no período em que chegaram; os pedidos delas contam mesmo
 * que tenham sido feitos depois (a venda é mérito do anúncio que trouxe).
 */
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { computeAdProfit, periodRange, spDayStartIso, type AdContact, type ProfitOrder, type ProfitReport, type SpendRow } from './profit';
import { loadAdsSettings, type AdsSettings } from './meta-ads';

const db = () => getSupabaseAdmin();
const CHUNK = 200;

export interface AdProfitResult extends ProfitReport {
    period: { from: string; to: string; label: string };
    settings: Pick<AdsSettings, 'ad_account_ids' | 'cost_per_delivered' | 'cost_per_frustrated' | 'last_sync_at' | 'last_sync_error' | 'send_purchase' | 'dataset_id'>;
}

const PERIOD_LABEL: Record<string, string> = { hoje: 'hoje', '7d': 'últimos 7 dias', '30d': 'últimos 30 dias' };

export async function loadAdProfit(userId: string, period: string): Promise<AdProfitResult> {
    const { from, to } = periodRange(period);
    const fromIso = spDayStartIso(from);
    const settings = await loadAdsSettings(userId);

    const [{ data: spendRows }, { data: adContacts }, { data: directContacts }, { data: hist }] = await Promise.all([
        db().from('ad_spend_daily').select('ad_id, ad_name, campaign_name, spend')
            .eq('user_id', userId).gte('day', from).lte('day', to).limit(5000),
        db().from('contacts').select('id, origin_ad')
            .eq('user_id', userId).not('origin_ad', 'is', null).gte('origin_captured_at', fromIso).limit(5000),
        db().from('contacts').select('id')
            .eq('user_id', userId).is('origin_ad', null).gte('created_at', fromIso).limit(5000),
        db().from('orders').select('status')
            .eq('user_id', userId).in('status', ['entregue', 'frustrado'])
            .gte('created_at', new Date(Date.now() - 90 * 86_400_000).toISOString()).limit(5000),
    ]);

    const contacts: AdContact[] = [
        ...((adContacts || []) as { id: string; origin_ad: { sourceId?: string | null; title?: string | null } | null }[]).map(c => ({
            id: c.id,
            ad_id: c.origin_ad?.sourceId ? String(c.origin_ad.sourceId) : null,
            ad_title: c.origin_ad?.title || null,
        })),
        ...((directContacts || []) as { id: string }[]).map(c => ({ id: c.id, ad_id: null, ad_title: null })),
    ];

    const orders: ProfitOrder[] = [];
    const ids = contacts.map(c => c.id);
    for (let i = 0; i < ids.length; i += CHUNK) {
        const { data } = await db().from('orders').select('contact_id, product_id, status, total_price, quantity, payment_fee, logzz_commission')
            .eq('user_id', userId).in('contact_id', ids.slice(i, i + CHUNK)).gte('created_at', fromIso);
        orders.push(...((data || []) as ProfitOrder[]));
    }

    const productIds = [...new Set(orders.map(o => o.product_id).filter((x): x is string => !!x))];
    const productCost: Record<string, number | null> = {};
    if (productIds.length) {
        const { data } = await db().from('products').select('id, cost').eq('user_id', userId).in('id', productIds);
        for (const p of (data || []) as { id: string; cost: number | string | null }[]) {
            productCost[p.id] = p.cost === null || p.cost === '' ? null : Number(p.cost);
        }
    }

    const histRows = (hist || []) as { status: string }[];
    const report = computeAdProfit({
        spend: ((spendRows || []) as SpendRow[]).map(r => ({ ...r, spend: Number(r.spend) || 0 })),
        contacts,
        orders,
        productCost,
        costs: { cost_per_delivered: settings.cost_per_delivered, cost_per_frustrated: settings.cost_per_frustrated },
        historicalDelivery: {
            delivered: histRows.filter(r => r.status === 'entregue').length,
            frustrated: histRows.filter(r => r.status === 'frustrado').length,
        },
    });

    return {
        ...report,
        period: { from, to, label: PERIOD_LABEL[period] || PERIOD_LABEL['7d'] },
        settings: {
            ad_account_ids: settings.ad_account_ids,
            cost_per_delivered: settings.cost_per_delivered,
            cost_per_frustrated: settings.cost_per_frustrated,
            last_sync_at: settings.last_sync_at,
            last_sync_error: settings.last_sync_error,
            send_purchase: settings.send_purchase,
            dataset_id: settings.dataset_id,
        },
    };
}
