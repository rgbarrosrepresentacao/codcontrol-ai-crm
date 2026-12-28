/**
 * Venda por link — Parte A: o link secreto de cada conta e o que fazer com cada aviso
 * das plataformas de pagamento. Não mexe na IA vendedora.
 *
 * Venda paga: vira pedido "pago" (sale_type = 'link'), a cliente vai para "Fechado" no CRM
 * (o follow-up para de chamar), o dono recebe o aviso de venda e, se a cliente veio de
 * anúncio, a Meta recebe a compra (só quando o dono ligou isso em Lucro por anúncio).
 */
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { encrypt, decrypt } from '@/lib/crypto';
import { hashWebhookToken, looksLikeWebhookToken, newWebhookToken } from '@/services/logzz/webhook';
import { NotificationService, type AlertChannel } from '@/services/whatsapp/notifications';
import { notifyUser } from '@/services/push/push';
import { salePush } from '@/services/push/push-content';
import { sendPurchaseToMeta } from '@/services/ads/meta-ads';
import { phoneKey, PROTECTED_TAGS } from '@/services/whatsapp/rules';
import { findPayLink, queuePaymentReminder } from './reminders';
import { formatBRL } from '@/services/whatsapp/product-sheet';
import { KIND_LABEL, PLATFORM_LABEL, nextOrderStatus, redactPayload, type PaymentEvent } from './parse';

const db = () => getSupabaseAdmin();

export function paymentWebhookUrl(token: string, baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://codcontrolpro.bond'): string {
    return `${baseUrl.replace(/\/+$/, '')}/api/pagamentos/webhook/${token}`;
}

export interface PaymentWebhookInfo { url: string | null; lastReceivedAt: string | null }

export async function getPaymentWebhook(userId: string): Promise<PaymentWebhookInfo> {
    const { data } = await db().from('payment_webhooks').select('token_encrypted, last_received_at').eq('user_id', userId).maybeSingle();
    if (!data) return { url: null, lastReceivedAt: null };
    let url: string | null = null;
    try {
        url = paymentWebhookUrl(decrypt(data.token_encrypted));
    } catch {
        url = null;
    }
    return { url, lastReceivedAt: data.last_received_at };
}

/** Cria o link (ou troca por um novo: o antigo para de funcionar na hora). */
export async function createPaymentWebhook(userId: string): Promise<string> {
    const token = newWebhookToken();
    const { error } = await db().from('payment_webhooks').upsert({
        user_id: userId,
        token_hash: hashWebhookToken(token),
        token_encrypted: encrypt(token),
        updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id' });
    if (error) throw new Error(error.message);
    return paymentWebhookUrl(token);
}

export async function findPaymentWebhookOwner(token: string): Promise<string | null> {
    if (!looksLikeWebhookToken(token)) return null;
    const { data } = await db().from('payment_webhooks').select('user_id').eq('token_hash', hashWebhookToken(token)).maybeSingle();
    return data?.user_id || null;
}

/* ─── Cliente e pedido ──────────────────────────────────────────────────── */

async function findContact(userId: string, phone: string | null): Promise<{ id: string; ai_tag: string | null } | null> {
    const key = phoneKey(phone);
    if (!key) return null;
    const { data } = await db().from('contacts').select('id, phone, ai_tag, updated_at')
        .eq('user_id', userId).ilike('phone', `%${key.slice(-8)}%`).order('updated_at', { ascending: false }).limit(10);
    const hit = (data || []).find(c => phoneKey(c.phone) === key);
    return hit ? { id: hit.id, ai_tag: hit.ai_tag } : null;
}

interface OrderRow { id: string; status: string; contact_id: string | null }

async function findOrder(userId: string, ev: PaymentEvent): Promise<OrderRow | null> {
    if (!ev.ref) return null;
    const { data } = await db().from('orders').select('id, status, contact_id')
        .eq('user_id', userId).eq('payment_platform', ev.platform).eq('payment_ref', ev.ref).maybeSingle();
    return (data as OrderRow | null) || null;
}

/** Número para avisar o dono: o da Evolution conectado; senão outro conectado. */
async function ownerChannel(userId: string): Promise<AlertChannel | null> {
    const { data } = await db().from('whatsapp_instances').select('id, user_id, instance_name, provider_type, status').eq('user_id', userId).neq('provider_type', 'INSTAGRAM');
    const connected = (data || []).filter(x => x.status === 'connected');
    const pick = connected.find(x => x.provider_type !== 'META') || connected[0];
    return pick ? { id: pick.id, user_id: pick.user_id, instance_name: pick.instance_name, provider_type: pick.provider_type } : null;
}

export function paidSaleMessage(ev: PaymentEvent, contactFound: boolean): string {
    const value = formatBRL(ev.amount);
    const fee = ev.fee ? ` (taxa da ${PLATFORM_LABEL[ev.platform]}: ${formatBRL(ev.fee)})` : '';
    return [
        '🎉 *Venda paga pelo link!*',
        '',
        `🛒 *Produto:* ${ev.product || 'não informado'}`,
        `💰 *Valor:* ${value || 'não informado'}${fee}`,
        `👤 *Cliente:* ${ev.name || 'não informado'}`,
        `📱 *WhatsApp:* ${ev.phone || 'não informado'}`,
        `🏷️ *Plataforma:* ${PLATFORM_LABEL[ev.platform]}`,
        '',
        contactFound
            ? 'Ela já conversou com você no CRM: a conversa foi para "Fechado" e o follow-up não vai mais chamar.'
            : 'Não achei essa cliente nas conversas do CRM (o telefone da compra é diferente ou ela comprou sem conversar).',
    ].join('\n');
}

async function onPaid(userId: string, orderId: string, ev: PaymentEvent, contactId: string | null): Promise<void> {
    if (contactId) {
        const blocked = ['COMPRADOR', 'FECHADO', ...PROTECTED_TAGS].join(',');
        await db().from('contacts').update({ ai_tag: 'FECHADO' }).eq('id', contactId).eq('user_id', userId)
            .or(`ai_tag.is.null,ai_tag.not.in.(${blocked})`);
        void sendPurchaseToMeta({ userId, orderId, contactId, conversationId: null, value: ev.amount, productName: ev.product, trigger: 'pago' });
    }
    void notifyUser(userId, 'sale', salePush(orderId, ev.name, ev.product, formatBRL(ev.amount)));
    const { data: profile } = await db().from('profiles').select('notification_whatsapp, sale_notifications_enabled').eq('id', userId).maybeSingle();
    if (profile?.sale_notifications_enabled && profile.notification_whatsapp) {
        const channel = await ownerChannel(userId);
        if (channel) await NotificationService.sendSaleNotification(channel, paidSaleMessage(ev, !!contactId), profile.notification_whatsapp, 'Venda paga pelo link');
    }
}

export interface PaymentResult { result: string; orderId: string | null; contactId: string | null; newlyPaid: boolean }

/** O que fazer com um aviso já lido. Nunca apaga nada; uma venda paga não volta atrás. */
export async function applyPaymentEvent(userId: string, ev: PaymentEvent): Promise<PaymentResult> {
    const touchesOrder = ['pago', 'aguardando', 'cancelado', 'recusado', 'expirado'].includes(ev.kind);
    if (!touchesOrder) return { result: `${KIND_LABEL[ev.kind]}: só guardado.`, orderId: null, contactId: null, newlyPaid: false };
    if (!ev.ref) return { result: 'O aviso veio sem o código da venda: só guardado.', orderId: null, contactId: null, newlyPaid: false };

    const contact = await findContact(userId, ev.phone);
    let order = await findOrder(userId, ev);
    const next = nextOrderStatus(order?.status ?? null, ev.kind);
    if (!next) {
        return { result: order ? `Pedido já estava "${order.status}": nada mudou.` : `${KIND_LABEL[ev.kind]} sem venda registrada: só guardado.`, orderId: order?.id || null, contactId: contact?.id || null, newlyPaid: false };
    }

    const nowIso = new Date().toISOString();
    const paidFields = next === 'pago' ? { paid_at: nowIso, total_price: ev.amount, payment_fee: ev.fee } : {};
    if (!order) {
        // Pix/boleto gerado: guarda o link de pagamento do produto (para o lembrete e para a IA reenviar).
        const payLink = next === 'aguardando_pagamento' ? await findPayLink(userId, ev.product, ev.amount) : null;
        const { data, error } = await db().from('orders').insert({
            user_id: userId,
            contact_id: contact?.id || null,
            product_name: ev.product,
            quantity: 1,
            total_price: ev.amount,
            customer_name: ev.name,
            customer_phone: ev.phone,
            status: next,
            sale_type: 'link',
            payment_platform: ev.platform,
            payment_ref: ev.ref,
            payment_fee: ev.fee,
            paid_at: next === 'pago' ? nowIso : null,
            raw_data: { origem: 'link_de_pagamento', email: ev.email, metodo: ev.method, ...(payLink ? { pay_link: payLink } : {}) },
        }).select('id, status, contact_id').single();
        if (error) {
            // Dois avisos da mesma venda ao mesmo tempo: o outro gravou primeiro.
            if (error.code !== '23505') throw new Error(error.message);
            order = await findOrder(userId, ev);
            const again = nextOrderStatus(order?.status ?? null, ev.kind);
            if (!order || !again) return { result: 'Aviso repetido: nada mudou.', orderId: order?.id || null, contactId: contact?.id || null, newlyPaid: false };
            await db().from('orders').update({ status: again, updated_at: nowIso, ...paidFields }).eq('id', order.id);
            if (again === 'pago') await onPaid(userId, order.id, ev, order.contact_id || contact?.id || null);
            return { result: `Pedido virou "${again}".`, orderId: order.id, contactId: contact?.id || null, newlyPaid: again === 'pago' };
        }
        order = data as OrderRow;
        if (next === 'pago') await onPaid(userId, order.id, ev, contact?.id || null);
        else if (next === 'aguardando_pagamento') await queuePaymentReminder({ userId, orderId: order.id, contactId: contact?.id || null });
        return { result: next === 'pago' ? 'Venda paga registrada.' : 'Venda aguardando pagamento registrada.', orderId: order.id, contactId: contact?.id || null, newlyPaid: next === 'pago' };
    }

    // Só muda se ninguém mudou antes (avisos fora de ordem ou repetidos).
    const { data: changed } = await db().from('orders').update({ status: next, updated_at: nowIso, ...paidFields })
        .eq('id', order.id).eq('status', order.status).select('id');
    if (!changed?.length) return { result: 'Aviso repetido: nada mudou.', orderId: order.id, contactId: contact?.id || null, newlyPaid: false };
    if (next === 'pago') await onPaid(userId, order.id, ev, order.contact_id || contact?.id || null);
    return { result: `Pedido virou "${next}".`, orderId: order.id, contactId: contact?.id || null, newlyPaid: next === 'pago' };
}

/** Guarda o aviso (sem dados sensíveis), aplica e anota o resultado. */
export async function processPaymentEvents(userId: string, events: PaymentEvent[], payload: unknown): Promise<PaymentResult[]> {
    const safe = redactPayload(payload);
    const out: PaymentResult[] = [];
    for (const ev of events) {
        let r: PaymentResult;
        try {
            r = await applyPaymentEvent(userId, ev);
        } catch (err) {
            r = { result: `Erro ao registrar: ${err instanceof Error ? err.message : String(err)}`.slice(0, 300), orderId: null, contactId: null, newlyPaid: false };
            console.error('[PAGAMENTOS] Falha ao aplicar aviso:', r.result);
        }
        await db().from('payment_events').insert({
            user_id: userId, platform: ev.platform, kind: ev.kind, raw_event: ev.rawEvent.slice(0, 120), ref: ev.ref,
            buyer_name: ev.name, buyer_email: ev.email, buyer_phone: ev.phone, product: ev.product, amount: ev.amount, fee: ev.fee,
            result: r.result, matched_order_id: r.orderId, matched_contact_id: r.contactId, payload: safe,
        });
        out.push(r);
    }
    await db().from('payment_webhooks').update({ last_received_at: new Date().toISOString() }).eq('user_id', userId);
    return out;
}

export interface PaymentOverview extends PaymentWebhookInfo {
    tableReady: boolean;
    recent: { platform: string; kind: string; raw_event: string | null; buyer_name: string | null; product: string | null; amount: number | null; result: string | null; received_at: string }[];
}

export async function paymentOverview(userId: string): Promise<PaymentOverview> {
    const { data, error } = await db().from('payment_events')
        .select('platform, kind, raw_event, buyer_name, product, amount, result, received_at')
        .eq('user_id', userId).order('received_at', { ascending: false }).limit(10);
    if (error) return { tableReady: false, url: null, lastReceivedAt: null, recent: [] };
    const info = await getPaymentWebhook(userId);
    return { tableReady: true, ...info, recent: (data || []) as PaymentOverview['recent'] };
}
