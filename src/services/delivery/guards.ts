/**
 * Avisos de entrega x follow-up de vendas: quem recebeu um aviso de entrega
 * (ou um pedido de avaliação) e não respondeu depois não recebe lembrete de venda.
 * Se as tabelas dos avisos ainda não existirem, nada é bloqueado.
 */
import { contactDoNotContactBlock } from '@/services/lgpd/do-not-contact';

type Db = ReturnType<typeof import('@/lib/supabase-admin').getSupabaseAdmin>;

/** Motivo para não mandar o follow-up de vendas, ou null se pode. */
export async function deliveryFollowUpBlock(supabase: Db, a: {
    contactId: string;
    /** Última mensagem da cliente nesta conversa. */
    lastInboundAt: string | null;
}): Promise<string | null> {
    const orderBlock = await orderFollowUpBlock(supabase, a.contactId);
    if (orderBlock) return orderBlock;
    const dncBlock = await contactDoNotContactBlock(supabase, a.contactId);
    if (dncBlock) return dncBlock;
    let q = supabase.from('delivery_notices').select('id').eq('contact_id', a.contactId).eq('status', 'enviado');
    if (a.lastInboundAt) q = q.gt('sent_at', a.lastInboundAt);
    const { data } = await q.limit(1);
    if (data?.length) return 'A última mensagem para a cliente foi um aviso de entrega.';
    let r = supabase.from('review_requests').select('id').eq('contact_id', a.contactId).eq('status', 'enviado');
    if (a.lastInboundAt) r = r.gt('sent_at', a.lastInboundAt);
    const { data: asked } = await r.limit(1);
    if (asked?.length) return 'A última mensagem para a cliente foi um pedido de avaliação.';
    let b = supabase.from('broadcast_recipients').select('id').eq('contact_id', a.contactId).eq('status', 'enviado');
    if (a.lastInboundAt) b = b.gt('sent_at', a.lastInboundAt);
    const { data: blasted } = await b.limit(1);
    return blasted?.length ? 'A última mensagem para a cliente foi um disparo.' : null;
}

/** Pedido em andamento: nunca recebe lembrete de venda. */
export const OPEN_ORDER_STATUSES = ['lancar', 'lancado', 'aguardando_pagamento'];
/** Recebeu ou pagou há pouco: também não recebe lembrete de venda. */
export const RECENT_DONE_STATUSES = ['entregue', 'pago'];
export const RECENT_DONE_DAYS = 30;

/** Motivo para não mandar lembrete de venda por causa de um pedido da cliente, ou null. */
export function orderBlockReason(orders: { status: string | null; updated_at?: string | null; created_at?: string | null }[], now: Date = new Date()): string | null {
    const since = now.getTime() - RECENT_DONE_DAYS * 24 * 60 * 60 * 1000;
    for (const o of orders) {
        const st = o.status || '';
        if (OPEN_ORDER_STATUSES.includes(st)) return 'A cliente tem um pedido em andamento: não recebe lembrete de venda.';
        const when = Date.parse(o.updated_at || o.created_at || '');
        if (RECENT_DONE_STATUSES.includes(st) && Number.isFinite(when) && when >= since) return 'A cliente comprou há pouco: não recebe lembrete de venda.';
    }
    return null;
}

async function orderFollowUpBlock(supabase: Db, contactId: string): Promise<string | null> {
    const { data, error } = await supabase.from('orders').select('status, updated_at, created_at')
        .eq('contact_id', contactId).in('status', [...OPEN_ORDER_STATUSES, ...RECENT_DONE_STATUSES]).limit(20);
    if (error || !data) return null;
    return orderBlockReason(data);
}
