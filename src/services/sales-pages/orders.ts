/**
 * Pedidos de página de venda: criar, pagar com o saldo, avisar o dono e acompanhar.
 * Nada aqui mostra segredo nem dado de outra conta.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { sendToAdmin } from '@/services/signup/source-code-sale';
import { notifyUser } from '@/services/push/push';
import {
    ADJUST_PRICE_REAIS, PAGE_PRICE_REAIS, adminPaidMessage, canMoveStatus, pageUrl,
    type CleanPageOrder, type PageOrderKind, type PageOrderStatus,
} from './rules';

const MICROS = 1_000_000;

export interface PageOrderRow {
    id: string;
    user_id: string;
    kind: PageOrderKind;
    page_id: string | null;
    product_id: string | null;
    product_name: string;
    description: string | null;
    highlights: string | null;
    style: string | null;
    cta_type: 'whatsapp' | 'link';
    whatsapp: string | null;
    checkout_url: string | null;
    desired_slug: string | null;
    photos: string[];
    status: PageOrderStatus;
    price_micros: number;
    paid_at: string | null;
    delivered_at: string | null;
    admin_note: string | null;
    created_at: string;
}

export interface SalesPageRow {
    id: string;
    order_id: string | null;
    slug: string;
    title: string;
    status: 'no_ar' | 'fora_do_ar';
    visits: number;
    whatsapp_clicks: number;
    checkout_clicks: number;
    published_at: string;
}

const ORDER_COLUMNS = 'id, user_id, kind, page_id, product_id, product_name, description, highlights, style, cta_type, whatsapp, checkout_url, desired_slug, photos, status, price_micros, paid_at, delivered_at, admin_note, created_at';
const PAGE_COLUMNS = 'id, order_id, slug, title, status, visits, whatsapp_clicks, checkout_clicks, published_at';

export async function overviewForUser(db: SupabaseClient, userId: string) {
    const [orders, pages, wallet, products] = await Promise.all([
        db.from('page_orders').select(ORDER_COLUMNS).eq('user_id', userId).order('created_at', { ascending: false }).limit(100),
        db.from('sales_pages').select(PAGE_COLUMNS).eq('user_id', userId).order('published_at', { ascending: false }),
        db.from('ai_wallets').select('balance_micros').eq('user_id', userId).maybeSingle(),
        db.from('products').select('id, name, description, regular_price, promo_price, offers, sale_mode, checkout_url').eq('user_id', userId).order('name'),
    ]);
    return {
        orders: (orders.data || []) as PageOrderRow[],
        pages: ((pages.data || []) as SalesPageRow[]).map(p => ({ ...p, url: pageUrl(p.slug) })),
        balanceMicros: Number(wallet.data?.balance_micros || 0),
        products: products.data || [],
        prices: { page: PAGE_PRICE_REAIS, adjust: ADJUST_PRICE_REAIS },
    };
}

/** O endereço já é de outra página ou de outro pedido em andamento de outra conta? */
export async function slugTaken(db: SupabaseClient, slug: string, userId: string): Promise<boolean> {
    const { data: page } = await db.from('sales_pages').select('user_id').eq('slug', slug).maybeSingle();
    if (page && page.user_id !== userId) return true;
    const { data: orders } = await db.from('page_orders').select('id').eq('desired_slug', slug).neq('user_id', userId)
        .in('status', ['na_fila', 'em_producao', 'pronta']).limit(1);
    return !!orders?.length;
}

export type PayResult = 'pago' | 'ja_pago' | 'saldo_insuficiente' | 'nao_encontrado' | 'erro';

/** Paga com o saldo (tudo ou nada, no banco). Pago → avisa o dono no WhatsApp. */
export async function payOrder(db: SupabaseClient, userId: string, orderId: string): Promise<PayResult> {
    const { data, error } = await db.rpc('page_order_pay', { p_user: userId, p_order: orderId });
    if (error) {
        console.error('[PAGINAS] Falha ao pagar o pedido:', error.message);
        return 'erro';
    }
    const result = String(data) as PayResult;
    if (result === 'pago') {
        try {
            const [{ data: order }, { data: profile }] = await Promise.all([
                db.from('page_orders').select(ORDER_COLUMNS).eq('id', orderId).maybeSingle(),
                db.from('profiles').select('name, email').eq('id', userId).maybeSingle(),
            ]);
            if (order) {
                const sent = await sendToAdmin(db, adminPaidMessage(order as PageOrderRow, { name: profile?.name || null, email: profile?.email || null }));
                if (!sent) console.warn(`[PAGINAS] Pedido ${orderId} pago, mas o aviso ao dono não saiu.`);
            }
        } catch (err) {
            console.error('[PAGINAS] Erro ao avisar o dono:', err instanceof Error ? err.message : err);
        }
    }
    return result;
}

export async function createOrder(
    db: SupabaseClient, userId: string, order: CleanPageOrder, kind: PageOrderKind = 'pagina', pageId: string | null = null,
): Promise<{ id: string } | null> {
    const price = kind === 'ajuste' ? ADJUST_PRICE_REAIS : PAGE_PRICE_REAIS;
    const { data, error } = await db.from('page_orders').insert({
        user_id: userId, kind, page_id: pageId, ...order, price_micros: price * MICROS,
    }).select('id').single();
    if (error || !data) {
        console.error('[PAGINAS] Falha ao criar o pedido:', error?.message);
        return null;
    }
    return { id: data.id as string };
}

/* ─── Administrador ─────────────────────────────────────────────────────────── */

export async function adminOverview(db: SupabaseClient) {
    const { data: orders } = await db.from('page_orders').select(ORDER_COLUMNS).neq('status', 'aguardando_pagamento')
        .order('paid_at', { ascending: false, nullsFirst: false }).limit(300);
    const rows = (orders || []) as PageOrderRow[];
    const userIds = [...new Set(rows.map(o => o.user_id))];
    const { data: profiles } = userIds.length
        ? await db.from('profiles').select('id, name, email').in('id', userIds)
        : { data: [] as { id: string; name: string | null; email: string | null }[] };
    const byId = new Map((profiles || []).map(p => [p.id, p]));
    const { data: pages } = await db.from('sales_pages').select('id, order_id, slug, title, status, visits, whatsapp_clicks, checkout_clicks, published_at, user_id').order('published_at', { ascending: false }).limit(500);
    return {
        orders: rows.map(o => ({ ...o, customer: byId.get(o.user_id) || null })),
        pages: ((pages || []) as unknown as (SalesPageRow & { user_id: string })[]).map(p => ({ ...p, url: pageUrl(p.slug), customer: byId.get(p.user_id) || null })),
    };
}

/**
 * Muda a situação de um pedido. Cancelar um pedido pago devolve o valor ao saldo.
 * Pronta → avisa o cliente no celular.
 */
export async function adminSetStatus(db: SupabaseClient, orderId: string, to: PageOrderStatus, note?: string | null): Promise<{ ok: boolean; error?: string }> {
    const { data: order } = await db.from('page_orders').select(ORDER_COLUMNS).eq('id', orderId).maybeSingle();
    if (!order) return { ok: false, error: 'Pedido não encontrado.' };
    const o = order as PageOrderRow;
    if (o.status !== to && !canMoveStatus(o.status, to)) return { ok: false, error: `Não dá para passar de "${o.status}" para "${to}".` };

    if (to === 'cancelado' && o.paid_at) {
        const { error } = await db.rpc('ai_wallet_credit', {
            p_user: o.user_id, p_micros: o.price_micros, p_kind: 'estorno', p_source: 'pagina',
            p_external_id: `estorno-pagina:${o.id}`, p_note: `Pedido de página cancelado: ${o.product_name}`,
        });
        if (error) return { ok: false, error: 'Não consegui devolver o valor ao saldo. Nada foi mudado.' };
    }

    const patch: Record<string, unknown> = { status: to, updated_at: new Date().toISOString() };
    if (note !== undefined) patch.admin_note = note ? note.slice(0, 1000) : null;
    if (to === 'pronta') patch.delivered_at = new Date().toISOString();
    const { error } = await db.from('page_orders').update(patch).eq('id', orderId);
    if (error) return { ok: false, error: 'Não consegui salvar.' };

    if (to === 'pronta' && o.status !== 'pronta') {
        await notifyUser(o.user_id, 'alert', {
            title: o.kind === 'ajuste' ? 'Ajuste da sua página pronto' : 'Sua página de venda está no ar',
            body: o.product_name,
            url: '/dashboard/paginas',
            tag: `pagina-${o.id}`,
        });
    }
    return { ok: true };
}

/** Tira do ar / põe de volta uma página (denúncia, pedido do cliente). */
export async function adminSetPageStatus(db: SupabaseClient, pageId: string, status: 'no_ar' | 'fora_do_ar'): Promise<boolean> {
    const { error } = await db.from('sales_pages').update({ status, updated_at: new Date().toISOString() }).eq('id', pageId);
    return !error;
}
