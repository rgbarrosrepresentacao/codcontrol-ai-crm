/**
 * Avisos de entrega pelo número de suporte (Evolution): configuração, fila,
 * envio e teste. Tudo começa desligado e só funciona com o "atualizar
 * sozinho" da Logzz ligado. Nunca manda para quem pediu para parar.
 */
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { evolutionApi } from '@/lib/evolution';
import { MetaProvider, type MetaConfig } from '@/services/whatsapp/MetaProvider';
import { MessageService } from '@/services/whatsapp/messages';
import { NotificationService, type AlertChannel } from '@/services/whatsapp/notifications';
import { formatBRL } from '@/services/whatsapp/product-sheet';
import { toWhatsAppJid } from '@/services/whatsapp/rules';
import {
    DEFAULT_TEXTS, NOTICE_KINDS, NOTICE_LABEL, addDays, firstName, formatDateBr, greeting, isSendHour,
    phoneDigits, renderNotice, spAt, spToday, weekdayPt, type NoticeKind,
} from './notice-text';
import { checkBeforeSend, planOnEvent, type NoticeSwitches } from './plan';

const db = () => getSupabaseAdmin();

export interface NoticeSettings {
    supportInstanceId: string | null;
    companyName: string;
    on: NoticeSwitches;
    alertOwner: boolean;
    /** Texto de cada aviso; vazio = texto padrão. */
    texts: Record<NoticeKind, string>;
    /** WhatsApp do suporte (a vendedora passa para a cliente). Só números, com 55. */
    supportPhone: string | null;
    /** WhatsApp de vendas (o suporte passa para quem quer comprar de novo). */
    salesPhone: string | null;
}

const COLS: Record<NoticeKind, { on: string; text: string }> = {
    agendado: { on: 'send_scheduled', text: 'text_scheduled' },
    dia_entrega: { on: 'send_delivery_day', text: 'text_delivery_day' },
    nao_entregue: { on: 'send_not_delivered', text: 'text_not_delivered' },
};

export function settingsFromRow(row: Record<string, unknown> | null | undefined): NoticeSettings {
    const r = row || {};
    const s: NoticeSettings = {
        supportInstanceId: typeof r.support_instance_id === 'string' ? r.support_instance_id : null,
        companyName: typeof r.company_name === 'string' ? r.company_name : '',
        on: { agendado: false, dia_entrega: false, nao_entregue: false },
        alertOwner: r.alert_owner === true,
        texts: { agendado: '', dia_entrega: '', nao_entregue: '' },
        supportPhone: typeof r.support_phone === 'string' ? phoneDigits(r.support_phone) : null,
        salesPhone: typeof r.sales_phone === 'string' ? phoneDigits(r.sales_phone) : null,
    };
    for (const kind of NOTICE_KINDS) {
        s.on[kind] = r[COLS[kind].on] === true;
        const t = r[COLS[kind].text];
        s.texts[kind] = typeof t === 'string' ? t : '';
    }
    return s;
}

export async function getNoticeSettings(userId: string): Promise<NoticeSettings> {
    const { data } = await db().from('delivery_notice_settings').select('*').eq('user_id', userId).maybeSingle();
    return settingsFromRow(data as Record<string, unknown> | null);
}

/** Texto que vai sair: o do dono ou, se vazio, o padrão. */
export function textFor(s: NoticeSettings, kind: NoticeKind): string {
    return s.texts[kind]?.trim() || DEFAULT_TEXTS[kind];
}

/** Confere a configuração antes de salvar. Devolve o problema em português, ou null. */
export async function settingsProblem(userId: string, s: NoticeSettings): Promise<string | null> {
    const anyOn = NOTICE_KINDS.some(k => s.on[k]);
    if (anyOn && !s.supportInstanceId) return 'Escolha o número de suporte antes de ligar os avisos.';
    if (anyOn && !s.companyName.trim()) return 'Escreva o nome da empresa (ele aparece nas mensagens).';
    if (s.supportPhone && !phoneDigits(s.supportPhone)) return 'O WhatsApp do suporte parece errado. Escreva com DDD, por exemplo (11) 91234-5678.';
    if (s.salesPhone && !phoneDigits(s.salesPhone)) return 'O WhatsApp de vendas parece errado. Escreva com DDD, por exemplo (11) 91234-5678.';
    if (s.supportInstanceId) {
        const { data } = await db().from('whatsapp_instances').select('id, provider_type').eq('id', s.supportInstanceId).eq('user_id', userId).maybeSingle();
        if (!data) return 'Número de suporte não encontrado.';
        if (data.provider_type === 'META') return 'O número de suporte precisa ser o da Evolution, não o da API Oficial.';
    }
    return null;
}

export async function saveNoticeSettings(userId: string, s: NoticeSettings): Promise<void> {
    const row: Record<string, unknown> = {
        user_id: userId,
        support_instance_id: s.supportInstanceId,
        company_name: s.companyName.trim() || null,
        alert_owner: s.alertOwner,
        support_phone: phoneDigits(s.supportPhone),
        sales_phone: phoneDigits(s.salesPhone),
        updated_at: new Date().toISOString(),
    };
    for (const kind of NOTICE_KINDS) {
        row[COLS[kind].on] = s.on[kind];
        const t = s.texts[kind].trim();
        // Igual ao padrão = guarda vazio, para receber as melhorias do texto padrão.
        row[COLS[kind].text] = t && t !== DEFAULT_TEXTS[kind] ? t : null;
    }
    const { error } = await db().from('delivery_notice_settings').upsert(row, { onConflict: 'user_id' });
    if (error) throw new Error(error.message);
}

interface OrderRow {
    id: string;
    status: string;
    delivery_date: string | null;
    logzz_status: string | null;
    contact_id: string | null;
    customer_name: string | null;
    customer_phone: string | null;
    product_name: string | null;
    total_price: number | string | null;
}
const ORDER_COLS = 'id, status, delivery_date, logzz_status, contact_id, customer_name, customer_phone, product_name, total_price';

/** Número para avisar o dono: o de suporte; senão outro conectado (a Meta tem seus próprios caminhos). */
async function ownerChannel(userId: string, supportInstanceId: string | null): Promise<AlertChannel | null> {
    const { data } = await db().from('whatsapp_instances').select('id, user_id, instance_name, provider_type, status').eq('user_id', userId);
    const connected = (data || []).filter(x => x.status === 'connected');
    const pick = connected.find(x => x.id === supportInstanceId) || connected.find(x => x.provider_type !== 'META') || connected[0];
    return pick ? { id: pick.id, user_id: pick.user_id, instance_name: pick.instance_name, provider_type: pick.provider_type } : null;
}

async function alertOwnerFailure(userId: string, s: NoticeSettings, order: OrderRow, raw: string): Promise<boolean> {
    const { data: profile } = await db().from('profiles').select('notification_whatsapp').eq('id', userId).maybeSingle();
    if (!profile?.notification_whatsapp) return false;
    const channel = await ownerChannel(userId, s.supportInstanceId);
    if (!channel) return false;
    const message = [
        '⚠️ *Entrega não deu certo*',
        '',
        `👤 *Cliente:* ${order.customer_name || 'Não informado'}`,
        `📱 *WhatsApp:* ${order.customer_phone || '—'}`,
        `📦 *Pedido:* ${order.product_name || '—'} — ${formatBRL(order.total_price) || 'valor a conferir'}`,
        `🚚 *Logzz:* ${raw}`,
        '',
        s.on.nao_entregue && order.contact_id
            ? 'O suporte vai mandar mensagem para a cliente remarcar.'
            : 'Fale com a cliente para remarcar a entrega.',
    ].join('\n');
    return NotificationService.sendSaleNotification(channel, message, profile.notification_whatsapp, 'Aviso de entrega não feita');
}

export interface DeliveryEventInput {
    userId: string;
    orderId: string;
    raw: string;
    /** Situação do pedido no CRM depois do aviso. */
    orderStatus: string;
    /** Data da entrega que veio no aviso. */
    deliveryDate: string | null;
    now?: Date;
}

/**
 * Aviso da Logzz com o "atualizar sozinho" ligado: guarda a data e a
 * situação da Logzz no pedido e põe as mensagens na fila. Devolve um texto
 * curto para o histórico de avisos (ou null). Nunca lança erro.
 */
export async function onLogzzOrderEvent(i: DeliveryEventInput): Promise<string | null> {
    try {
        const now = i.now || new Date();
        const { data } = await db().from('orders').select(ORDER_COLS).eq('id', i.orderId).eq('user_id', i.userId).maybeSingle();
        const order = data as OrderRow | null;
        if (!order) return null;

        const patch: Record<string, unknown> = { logzz_status: i.raw.slice(0, 80), logzz_status_at: now.toISOString() };
        if (i.deliveryDate && i.deliveryDate !== order.delivery_date) patch.delivery_date = i.deliveryDate;
        await db().from('orders').update(patch).eq('id', order.id).eq('user_id', i.userId);

        const settings = await getNoticeSettings(i.userId);
        const plan = planOnEvent({
            raw: i.raw,
            prevRaw: order.logzz_status,
            orderStatus: i.orderStatus,
            deliveryDate: i.deliveryDate || order.delivery_date,
            today: spToday(now),
            now,
            on: settings.on,
        });

        for (const drop of plan.drops) {
            let q = db().from('delivery_notices').update({ status: 'pulado', detail: drop.reason })
                .eq('order_id', order.id).eq('user_id', i.userId).eq('status', 'pendente').in('kind', drop.kinds);
            if (drop.keepRef !== null) q = q.neq('ref', drop.keepRef);
            await q;
        }

        const notes: string[] = [];
        if (plan.queue.length && !order.contact_id) {
            notes.push('pedido sem conversa no CRM: nenhuma mensagem para a cliente');
        } else if (plan.queue.length) {
            const rows = plan.queue.map(n => ({
                user_id: i.userId,
                order_id: order.id,
                contact_id: order.contact_id,
                kind: n.kind,
                ref: n.ref,
                scheduled_for: n.scheduledFor.toISOString(),
            }));
            const { data: added, error } = await db().from('delivery_notices')
                .upsert(rows, { onConflict: 'order_id,kind,ref', ignoreDuplicates: true })
                .select('kind');
            if (error) console.error('[DELIVERY_NOTICES] Não consegui pôr os avisos na fila:', error.message);
            for (const r of (added || []) as { kind: NoticeKind }[]) notes.push(`mensagem "${NOTICE_LABEL[r.kind]}" na fila`);
        }
        if (plan.newFailure && settings.alertOwner) {
            notes.push(await alertOwnerFailure(i.userId, settings, order, i.raw) ? 'dono avisado no WhatsApp' : 'o aviso ao dono não saiu');
        }
        if (!notes.length) return null;
        const text = notes.join('; ');
        return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
    } catch (err) {
        console.error('[DELIVERY_NOTICES] Erro ao tratar o aviso da Logzz:', err instanceof Error ? err.message : err);
        return null;
    }
}

interface DueNotice { id: string; user_id: string; order_id: string; kind: NoticeKind; ref: string; scheduled_for: string }
interface Instance { id: string; instance_name: string; provider_type: string | null; status: string | null }
interface UserCtx { settings: NoticeSettings; autoUpdate: boolean; instance: Instance | null }

/** No máximo isso por rodada (o cron roda a cada 5 minutos): espalha os envios. */
export const MAX_PER_RUN = 15;
const KIND_ORDER: Record<NoticeKind, number> = { nao_entregue: 0, dia_entrega: 1, agendado: 2 };
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

async function loadUserCtx(userId: string): Promise<UserCtx> {
    const settings = await getNoticeSettings(userId);
    const { data: hook } = await db().from('logzz_webhooks').select('auto_update').eq('user_id', userId).maybeSingle();
    let instance: Instance | null = null;
    if (settings.supportInstanceId) {
        const { data } = await db().from('whatsapp_instances').select('id, instance_name, provider_type, status')
            .eq('id', settings.supportInstanceId).eq('user_id', userId).maybeSingle();
        instance = (data as Instance | null) || null;
    }
    return { settings, autoUpdate: !!hook?.auto_update, instance };
}

async function finish(id: string, status: 'enviado' | 'falhou' | 'pulado', detail: string | null, sentAt?: string) {
    const patch: Record<string, unknown> = { status, detail };
    if (sentAt) patch.sent_at = sentAt;
    await db().from('delivery_notices').update(patch).eq('id', id);
}

/** Grava a mensagem na conversa da cliente (aparece no Chat ao Vivo). Nunca lança erro. */
async function recordInChat(userId: string, instanceId: string, contactId: string, text: string, messageId: string | undefined, kind: NoticeKind) {
    try {
        let { data: conv } = await db().from('conversations').select('id').eq('user_id', userId).eq('contact_id', contactId).maybeSingle();
        if (!conv) {
            const created = await db().from('conversations').insert({ user_id: userId, instance_id: instanceId, contact_id: contactId, status: 'open' }).select('id').maybeSingle();
            conv = created.data;
        }
        if (!conv) return;
        await MessageService.save({
            user_id: userId,
            conversation_id: conv.id,
            instance_id: instanceId,
            contact_id: contactId,
            message_id: messageId,
            from_me: true,
            content: text,
            type: 'text',
            ai_generated: false,
            payload: { source: 'delivery_notice', kind },
        });
    } catch (err) {
        console.error('[DELIVERY_NOTICES] Mensagem enviada, mas não foi gravada na conversa:', err instanceof Error ? err.message : err);
    }
}

export interface RunResult { sent: number; skipped: number; failed: number; later: number; waiting: number; note?: string }

/**
 * Cron (a cada 5 minutos): manda os avisos da fila que já estão na hora.
 * Só entre 8h e 21h. Confere tudo de novo antes de cada mensagem.
 */
export async function processDueNotices(opts: { now?: Date; pauseMs?: () => number } = {}): Promise<RunResult> {
    const now = opts.now || new Date();
    const pauseMs = opts.pauseMs || (() => 4000 + Math.floor(Math.random() * 4000));
    const res: RunResult = { sent: 0, skipped: 0, failed: 0, later: 0, waiting: 0 };
    if (!isSendHour(now)) return { ...res, note: 'Fora do horário (só das 8h às 21h).' };

    // Envio que parou no meio (o servidor reiniciou): marca para o dono conferir.
    await db().from('delivery_notices').update({ status: 'falhou', detail: 'O envio foi interrompido; confira a conversa.' })
        .eq('status', 'enviando').lt('sent_at', new Date(now.getTime() - 15 * 60_000).toISOString());

    const { data, error } = await db().from('delivery_notices')
        .select('id, user_id, order_id, kind, ref, scheduled_for')
        .eq('status', 'pendente').lte('scheduled_for', now.toISOString())
        .order('scheduled_for', { ascending: true }).limit(100);
    if (error) throw new Error(error.message);
    const due = ((data || []) as DueNotice[])
        .sort((a, b) => a.scheduled_for.localeCompare(b.scheduled_for) || KIND_ORDER[a.kind] - KIND_ORDER[b.kind]);

    const users = new Map<string, UserCtx>();
    const today = spToday(now);
    for (const n of due) {
        if (res.sent >= MAX_PER_RUN) break;
        let ctx = users.get(n.user_id);
        if (!ctx) {
            ctx = await loadUserCtx(n.user_id);
            users.set(n.user_id, ctx);
        }
        if (!ctx.autoUpdate) {
            await finish(n.id, 'pulado', 'O "atualizar sozinho" da Logzz está desligado.');
            res.skipped++;
            continue;
        }
        if (!ctx.instance || ctx.instance.provider_type === 'META') {
            await finish(n.id, 'pulado', 'Sem número de suporte da Evolution escolhido.');
            res.skipped++;
            continue;
        }
        if (ctx.instance.status !== 'connected') {
            // Fica na fila: sai quando o número voltar (ou é descartado depois de 2 dias).
            res.waiting++;
            continue;
        }

        // Pega o aviso para esta rodada; se outra rodada já pegou, pula.
        const { data: claimed } = await db().from('delivery_notices')
            .update({ status: 'enviando', sent_at: new Date().toISOString() })
            .eq('id', n.id).eq('status', 'pendente').select('id');
        if (!claimed?.length) continue;

        const { data: orderData } = await db().from('orders').select(ORDER_COLS).eq('id', n.order_id).eq('user_id', n.user_id).maybeSingle();
        const order = orderData as OrderRow | null;
        if (!order) {
            await finish(n.id, 'pulado', 'O pedido foi apagado.');
            res.skipped++;
            continue;
        }
        const { data: contact } = order.contact_id
            ? await db().from('contacts').select('id, whatsapp_id, ai_tag, name').eq('id', order.contact_id).eq('user_id', n.user_id).maybeSingle()
            : { data: null };
        const { data: sentToday } = await db().from('delivery_notices').select('id')
            .eq('order_id', order.id).eq('status', 'enviado').gte('sent_at', spAt(today, 0).toISOString()).limit(1);

        const check = checkBeforeSend({
            kind: n.kind,
            ref: n.ref,
            scheduledFor: new Date(n.scheduled_for),
            now,
            today,
            orderStatus: order.status,
            orderDeliveryDate: order.delivery_date,
            orderRaw: order.logzz_status,
            contactTag: contact?.ai_tag ?? null,
            hasJid: !!contact?.whatsapp_id,
            sentTodayForOrder: !!sentToday?.length,
            on: ctx.settings.on,
        });
        if (check.action === 'skip') {
            await finish(n.id, 'pulado', check.reason);
            res.skipped++;
            continue;
        }
        if (check.action === 'later') {
            await db().from('delivery_notices').update({ status: 'pendente', scheduled_for: check.until.toISOString(), detail: check.reason, sent_at: null }).eq('id', n.id);
            res.later++;
            continue;
        }

        const text = renderNotice(textFor(ctx.settings, n.kind), {
            saudacao: greeting(now),
            nome: firstName(order.customer_name || contact!.name),
            produto: order.product_name,
            valor: formatBRL(order.total_price),
            dia: weekdayPt(n.ref),
            data: formatDateBr(n.ref),
            empresa: ctx.settings.companyName,
        });
        if (res.sent > 0) await sleep(pauseMs());
        const sent = await MessageService.send(ctx.instance.id, contact!.whatsapp_id, text);
        if (!sent.success) {
            await finish(n.id, 'falhou', `Não saiu pelo número de suporte: ${sent.error || 'erro desconhecido'}`.slice(0, 200));
            res.failed++;
            continue;
        }
        await recordInChat(n.user_id, ctx.instance.id, contact!.id, text, sent.messageId, n.kind);
        await finish(n.id, 'enviado', null, new Date().toISOString());
        res.sent++;
        console.log(`[DELIVERY_NOTICES] "${NOTICE_LABEL[n.kind]}" enviado (pedido ${order.id}).`);
    }

    // Histórico: não fica para sempre.
    await db().from('delivery_notices').delete().neq('status', 'pendente').lt('created_at', new Date(now.getTime() - 120 * 86_400_000).toISOString());
    return res;
}

const lastTest = new Map<string, number>();

/** "Testar no meu número": manda o texto, com dados de exemplo, para o WhatsApp de avisos do dono. */
export async function sendTestNotice(userId: string, input: { kind: NoticeKind; text: string; companyName: string; instanceId: string }): Promise<{ ok: boolean; error?: string }> {
    const last = lastTest.get(userId) || 0;
    if (Date.now() - last < 10_000) return { ok: false, error: 'Espere alguns segundos antes de testar de novo.' };
    const { data: profile } = await db().from('profiles').select('notification_whatsapp').eq('id', userId).maybeSingle();
    if (!profile?.notification_whatsapp) return { ok: false, error: 'Cadastre o seu WhatsApp de avisos em Configurações primeiro.' };
    const { data: inst } = await db().from('whatsapp_instances').select('id, provider_type, status').eq('id', input.instanceId).eq('user_id', userId).maybeSingle();
    if (!inst) return { ok: false, error: 'Escolha o número de suporte.' };
    if (inst.provider_type === 'META') return { ok: false, error: 'O número de suporte precisa ser o da Evolution.' };
    if (inst.status !== 'connected') return { ok: false, error: 'O número de suporte está desconectado.' };

    lastTest.set(userId, Date.now());
    const { data: lastOrder } = await db().from('orders').select('product_name, total_price').eq('user_id', userId)
        .order('created_at', { ascending: false }).limit(1).maybeSingle();
    const tomorrow = addDays(spToday(), 1);
    const text = renderNotice(input.text.trim() || DEFAULT_TEXTS[input.kind], {
        saudacao: greeting(),
        nome: 'Maria',
        produto: lastOrder?.product_name || 'Produto de exemplo',
        valor: formatBRL(lastOrder?.total_price) || 'R$ 197,00',
        dia: weekdayPt(tomorrow),
        data: formatDateBr(tomorrow),
        empresa: input.companyName,
    });
    const sent = await MessageService.send(inst.id, toWhatsAppJid(profile.notification_whatsapp), text);
    return sent.success ? { ok: true } : { ok: false, error: 'O número de suporte não conseguiu enviar. Confira se ele está conectado.' };
}

export interface RecentNotice {
    kind: NoticeKind;
    ref: string;
    status: string;
    detail: string | null;
    scheduled_for: string;
    sent_at: string | null;
    created_at: string;
    cliente: string;
    produto: string | null;
}

export async function recentNotices(userId: string, limit = 20): Promise<RecentNotice[]> {
    const { data } = await db().from('delivery_notices')
        .select('kind, ref, status, detail, scheduled_for, sent_at, created_at, orders(customer_name, product_name)')
        .eq('user_id', userId).order('created_at', { ascending: false }).limit(limit);
    return ((data || []) as unknown as (Omit<RecentNotice, 'cliente' | 'produto'> & { orders: { customer_name: string | null; product_name: string | null } | null })[])
        .map(({ orders, ...r }) => ({ ...r, cliente: firstName(orders?.customer_name) || 'Cliente', produto: orders?.product_name || null }));
}

export interface NoticeOverview {
    settings: NoticeSettings;
    defaults: Record<NoticeKind, string>;
    hasWebhook: boolean;
    autoUpdate: boolean;
    ownerPhoneSet: boolean;
    instances: { id: string; name: string; phone: string | null; provider: string | null; connected: boolean }[];
    /** Números lidos direto do WhatsApp conectado, para preencher a tela (só quando ainda estão vazios). */
    suggested: { supportPhone: string | null; salesPhone: string | null };
    recent: RecentNotice[];
}

interface InstanceRow {
    id: string;
    instance_name: string;
    display_name: string | null;
    phone_number: string | null;
    provider_type: string | null;
    status: string | null;
    meta_config: unknown;
    meta_access_token_encrypted: string | null;
}

const withTimeout = <T>(p: Promise<T>, ms: number): Promise<T | null> =>
    Promise.race([p.catch(() => null), new Promise<null>(r => setTimeout(() => r(null), ms))]);

const field = (o: unknown, key: string): unknown => (o && typeof o === 'object' ? (o as Record<string, unknown>)[key] : undefined);
const text = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

/** Número do WhatsApp conectado na Evolution (v2: name/ownerJid; v1: instance.instanceName/owner). Nunca lança erro. */
async function evolutionPhone(instanceName: string): Promise<string | null> {
    const list = await withTimeout(evolutionApi.fetchInstances() as Promise<unknown>, 4000);
    if (!Array.isArray(list)) return null;
    const item = list.find(x => field(x, 'name') === instanceName || field(x, 'instanceName') === instanceName || field(field(x, 'instance'), 'instanceName') === instanceName);
    if (!item) return null;
    return phoneDigits(text(field(item, 'ownerJid')) || text(field(item, 'owner')) || text(field(item, 'number')) || text(field(field(item, 'instance'), 'owner')));
}

/** Número do WhatsApp da API Oficial, lido na Meta. Nunca lança erro. */
async function metaPhone(i: InstanceRow): Promise<string | null> {
    if (!i.meta_config || !i.meta_access_token_encrypted) return null;
    const r = await withTimeout(new MetaProvider(i.meta_config as MetaConfig, i.meta_access_token_encrypted).validateCredentials(), 4000);
    return phoneDigits(r?.phone || null);
}

export async function noticeOverview(userId: string): Promise<NoticeOverview> {
    const [settings, hook, instancesData, profile, recent] = await Promise.all([
        getNoticeSettings(userId),
        db().from('logzz_webhooks').select('auto_update').eq('user_id', userId).maybeSingle().then(r => r.data),
        db().from('whatsapp_instances')
            .select('id, instance_name, display_name, phone_number, provider_type, status, meta_config, meta_access_token_encrypted')
            .eq('user_id', userId).order('created_at').then(r => r.data || []),
        db().from('profiles').select('notification_whatsapp').eq('id', userId).maybeSingle().then(r => r.data),
        recentNotices(userId),
    ]);
    const instances = instancesData as InstanceRow[];
    const evolution = instances.filter(i => i.provider_type !== 'META');
    const supportInst = instances.find(i => i.id === settings.supportInstanceId) || (evolution.length === 1 ? evolution[0] : null);
    const metaInst = instances.find(i => i.provider_type === 'META') || null;
    const [supportPhone, salesPhone] = await Promise.all([
        !settings.supportPhone && supportInst && supportInst.provider_type !== 'META'
            ? (phoneDigits(supportInst.phone_number) || evolutionPhone(supportInst.instance_name)) : null,
        !settings.salesPhone && metaInst ? (phoneDigits(metaInst.phone_number) || metaPhone(metaInst)) : null,
    ]);
    return {
        settings,
        defaults: DEFAULT_TEXTS,
        hasWebhook: !!hook,
        autoUpdate: !!hook?.auto_update,
        ownerPhoneSet: !!profile?.notification_whatsapp,
        instances: instances.map(i => ({
            id: i.id,
            name: i.display_name || i.instance_name,
            phone: i.phone_number || null,
            provider: i.provider_type,
            connected: i.status === 'connected',
        })),
        suggested: { supportPhone, salesPhone },
        recent,
    };
}
