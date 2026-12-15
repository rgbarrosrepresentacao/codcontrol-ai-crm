/**
 * Avisos (webhook) da Logzz: o link secreto de cada dono e o que fazer com
 * cada aviso. Enquanto "atualizar sozinho" estiver desligado, o CRM só
 * guarda o aviso e diz o que faria; nada muda nos pedidos.
 */
import crypto from 'crypto';
import { sendDeliveredPurchase } from '@/services/ads/meta-ads';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { encrypt, decrypt } from '@/lib/crypto';
import { attentionNote, extractLogzzFields, mapLogzzStatus, parseDeliveryDate, phoneTail, pickOrder, secondaryOf, shouldApply, STATUS_LABEL, type OrderLite, type OrderStatus } from './webhook-parse';
import { onLogzzOrderEvent } from '@/services/delivery/notices';

const db = () => getSupabaseAdmin();
const KEEP_DAYS = 60;

export function newWebhookToken(): string {
    return crypto.randomBytes(32).toString('base64url');
}

export function hashWebhookToken(token: string): string {
    return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

export function looksLikeWebhookToken(token: string | null | undefined): boolean {
    return !!token && /^[A-Za-z0-9_-]{40,64}$/.test(token);
}

export function webhookUrl(token: string, baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://codcontrolpro.bond'): string {
    return `${baseUrl.replace(/\/+$/, '')}/api/logzz/webhook/${token}`;
}

export interface WebhookInfo { url: string | null; autoUpdate: boolean; lastReceivedAt: string | null }

export async function getWebhookInfo(userId: string): Promise<WebhookInfo> {
    const { data } = await db().from('logzz_webhooks').select('token_encrypted, auto_update, last_received_at').eq('user_id', userId).maybeSingle();
    if (!data) return { url: null, autoUpdate: false, lastReceivedAt: null };
    let url: string | null = null;
    try {
        url = webhookUrl(decrypt(data.token_encrypted));
    } catch {
        url = null;
    }
    return { url, autoUpdate: !!data.auto_update, lastReceivedAt: data.last_received_at };
}

/** Cria o link (ou troca por um novo: o antigo para de funcionar). Começa só escutando. */
export async function createWebhook(userId: string): Promise<string> {
    const token = newWebhookToken();
    const { data: existing } = await db().from('logzz_webhooks').select('auto_update').eq('user_id', userId).maybeSingle();
    const { error } = await db().from('logzz_webhooks').upsert({
        user_id: userId,
        token_hash: hashWebhookToken(token),
        token_encrypted: encrypt(token),
        auto_update: existing?.auto_update ?? false,
        updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id' });
    if (error) throw new Error(error.message);
    return webhookUrl(token);
}

export async function setAutoUpdate(userId: string, on: boolean): Promise<void> {
    const { data, error } = await db().from('logzz_webhooks').update({ auto_update: on, updated_at: new Date().toISOString() }).eq('user_id', userId).select('user_id');
    if (error) throw new Error(error.message);
    if (!data || !data.length) throw new Error('Crie o link primeiro.');
}

export async function findWebhookOwner(token: string): Promise<{ userId: string; autoUpdate: boolean } | null> {
    if (!looksLikeWebhookToken(token)) return null;
    const { data } = await db().from('logzz_webhooks').select('user_id, auto_update').eq('token_hash', hashWebhookToken(token)).maybeSingle();
    return data ? { userId: data.user_id, autoUpdate: !!data.auto_update } : null;
}

export interface EventResult { applied: boolean; result: string; mappedStatus: OrderStatus | null; orderId: string | null }

/** Guarda o aviso, acha o pedido e (se ligado) muda a situação. */
export async function processLogzzEvent(userId: string, payload: unknown, autoUpdate: boolean): Promise<EventResult> {
    const fields = extractLogzzFields(payload);
    const mapped = mapLogzzStatus(fields.statusRaw);
    const secondary = secondaryOf(payload);
    const attention = attentionNote(fields.statusRaw);

    let order: OrderLite | null = null;
    if (fields.logzzOrderId || fields.phone) {
        const { data } = await db().from('orders')
            .select('id, status, customer_phone, created_at, logzz_order_id')
            .eq('user_id', userId)
            .gte('created_at', new Date(Date.now() - 120 * 86_400_000).toISOString())
            .order('created_at', { ascending: false })
            .limit(1000);
        order = pickOrder((data || []) as OrderLite[], fields);
    }

    let applied = false;
    let result: string;
    const currentLabel = order ? STATUS_LABEL[order.status as OrderStatus] || order.status : '';
    if (!fields.statusRaw) result = 'Aviso sem situação reconhecida.';
    // Pedido secundário (ligado a outro pedido da Logzz): só guarda, para não confundir o pedido principal.
    else if (secondary) result = `Pedido secundário da Logzz${secondary !== '?' ? ` (do pedido ${secondary})` : ''}: só guardado, nada mudou.`;
    else if (attention) result = attention;
    else if (!mapped) result = `Situação "${fields.statusRaw}" ainda não é conhecida pelo CRM; nada mudou.`;
    else if (!order) result = `Nenhum pedido do CRM com esse telefone (situação: ${STATUS_LABEL[mapped]}).`;
    else if (!shouldApply(order.status, mapped, fields.statusRaw)) {
        result = autoUpdate
            ? `O pedido já está "${currentLabel}"; nada mudou.`
            : `Só escutando: o pedido já está "${currentLabel}"; nada mudaria.`;
    } else if (!autoUpdate) result = `Só escutando: o pedido iria para "${STATUS_LABEL[mapped]}".`;
    else {
        const patch: Record<string, unknown> = { status: mapped };
        if (fields.logzzOrderId && !order.logzz_order_id) patch.logzz_order_id = fields.logzzOrderId;
        const { error } = await db().from('orders').update(patch).eq('id', order.id).eq('user_id', userId);
        if (error) result = `Erro ao mudar o pedido: ${error.message}`;
        else {
            applied = true;
            result = `Pedido marcado como "${STATUS_LABEL[mapped]}".`;
            // Pedido entregue: a Meta aprende com quem recebeu (se o dono escolheu avisar na entrega).
            if (mapped === 'entregue') void sendDeliveredPurchase(userId, order.id);
        }
    }
    // Mesmo sem mudar a situação, liga o pedido ao da Logzz para os próximos avisos.
    if (autoUpdate && order && !applied && !secondary && fields.logzzOrderId && !order.logzz_order_id) {
        await db().from('orders').update({ logzz_order_id: fields.logzzOrderId }).eq('id', order.id).eq('user_id', userId);
    }
    // Avisos de entrega: guarda a data e a situação da Logzz no pedido e põe as mensagens na fila
    // (cada mensagem tem seu interruptor, todos começam desligados).
    if (autoUpdate && order && !secondary && fields.statusRaw) {
        const note = await onLogzzOrderEvent({
            userId,
            orderId: order.id,
            raw: fields.statusRaw,
            orderStatus: applied && mapped ? mapped : order.status,
            deliveryDate: parseDeliveryDate(payload),
        });
        if (note) result = `${result} ${note}`;
    }

    await db().from('logzz_webhook_events').insert({
        user_id: userId,
        payload: payload as object,
        status_raw: fields.statusRaw,
        mapped_status: mapped,
        logzz_order_id: fields.logzzOrderId,
        phone_tail: phoneTail(fields.phone),
        matched_order_id: order?.id || null,
        applied,
        result,
    });
    await db().from('logzz_webhooks').update({ last_received_at: new Date().toISOString() }).eq('user_id', userId);
    // Os avisos guardam dados de clientes: não ficam para sempre.
    await db().from('logzz_webhook_events').delete().eq('user_id', userId).lt('received_at', new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString());

    console.log(`[LOGZZ_WEBHOOK] Usuário ${userId}: "${fields.statusRaw ?? '-'}" → ${mapped ?? '-'} | pedido ${order?.id ?? '-'} | ${result}`);
    return { applied, result, mappedStatus: mapped, orderId: order?.id || null };
}

export interface RecentEvent {
    received_at: string;
    status_raw: string | null;
    mapped_status: string | null;
    phone_tail: string | null;
    applied: boolean;
    result: string | null;
}

export async function recentEvents(userId: string, limit = 15): Promise<RecentEvent[]> {
    const { data } = await db().from('logzz_webhook_events')
        .select('received_at, status_raw, mapped_status, phone_tail, applied, result')
        .eq('user_id', userId).order('received_at', { ascending: false }).limit(limit);
    return (data || []) as RecentEvent[];
}
