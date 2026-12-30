/**
 * Avisos de entrega para a cliente, pelo número oficial (API da Meta):
 * configuração, fila, envio, teste e modelos da Meta. Tudo começa desligado e
 * só funciona com o "atualizar sozinho" da Logzz ligado. Nunca manda para
 * quem pediu para parar.
 * Economia: se a cliente falou com o número oficial nas últimas 24 horas, o
 * aviso sai como mensagem normal (grátis); senão, sai pelo modelo aprovado
 * (pago). O texto é o mesmo nos dois casos.
 */
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { MetaProvider, type MetaConfig } from '@/services/whatsapp/MetaProvider';
import { MessageService } from '@/services/whatsapp/messages';
import { NotificationService, type AlertChannel } from '@/services/whatsapp/notifications';
import { formatBRL } from '@/services/whatsapp/product-sheet';
import { isWithinServiceWindow, phoneKey, toWhatsAppJid } from '@/services/whatsapp/rules';
import {
    NOTICE_KINDS, NOTICE_LABEL, TEMPLATE_EXAMPLE, TEMPLATE_LANGUAGE, TEMPLATE_NAME, addDays, fillTemplate,
    isSendHour, spAt, spToday, templateBody, templateParams, type NoticeKind,
} from './notice-text';
import { checkBeforeSend, noticeJid, planOnEvent, type NoticeSwitches } from './plan';

const db = () => getSupabaseAdmin();

export interface NoticeSettings {
    /** Vai fixo no texto dos modelos da Meta. */
    companyName: string;
    on: NoticeSwitches;
    alertOwner: boolean;
}

const ON_COLS: Record<NoticeKind, string> = {
    agendado: 'send_scheduled',
    dia_entrega: 'send_delivery_day',
    nao_entregue: 'send_not_delivered',
};

export function settingsFromRow(row: Record<string, unknown> | null | undefined): NoticeSettings {
    const r = row || {};
    const s: NoticeSettings = {
        companyName: typeof r.company_name === 'string' ? r.company_name : '',
        on: { agendado: false, dia_entrega: false, nao_entregue: false },
        alertOwner: r.alert_owner === true,
    };
    for (const kind of NOTICE_KINDS) s.on[kind] = r[ON_COLS[kind]] === true;
    return s;
}

export async function getNoticeSettings(userId: string): Promise<NoticeSettings> {
    const { data } = await db().from('delivery_notice_settings').select('*').eq('user_id', userId).maybeSingle();
    return settingsFromRow(data as Record<string, unknown> | null);
}

// ── Número oficial e modelos da Meta ──

export interface OfficialNumber {
    id: string;
    name: string;
    status: string | null;
    meta_config: unknown;
    meta_access_token_encrypted: string | null;
}

/**
 * Número oficial (API da Meta) do dono: é por ele que os avisos saem.
 * Com `instanceId`, aquele número (se for desta conta); sem ele, o primeiro.
 */
export async function officialNumber(userId: string, instanceId?: string | null): Promise<OfficialNumber | null> {
    let query = db().from('whatsapp_instances')
        .select('id, instance_name, display_name, status, meta_config, meta_access_token_encrypted')
        .eq('user_id', userId).eq('provider_type', 'META');
    if (instanceId) query = query.eq('id', instanceId);
    const { data } = await query.order('created_at', { ascending: true }).limit(1).maybeSingle();
    if (!data) return null;
    const row = data as { id: string; instance_name: string; display_name: string | null; status: string | null; meta_config: unknown; meta_access_token_encrypted: string | null };
    return { id: row.id, name: row.display_name || row.instance_name, status: row.status, meta_config: row.meta_config, meta_access_token_encrypted: row.meta_access_token_encrypted };
}

/** Todos os números oficiais da conta, o mais antigo primeiro. */
export async function officialNumbers(userId: string): Promise<{ id: string; name: string; connected: boolean }[]> {
    const { data } = await db().from('whatsapp_instances')
        .select('id, instance_name, display_name, status')
        .eq('user_id', userId).eq('provider_type', 'META')
        .order('created_at', { ascending: true });
    return ((data || []) as { id: string; instance_name: string; display_name: string | null; status: string | null }[])
        .map(r => ({ id: r.id, name: r.display_name || r.instance_name, connected: r.status === 'connected' }));
}

export function providerFor(n: OfficialNumber | null): MetaProvider | null {
    if (!n?.meta_config || !n.meta_access_token_encrypted) return null;
    try {
        return new MetaProvider(n.meta_config as MetaConfig, n.meta_access_token_encrypted);
    } catch {
        return null;
    }
}

export type TemplateState = 'aprovado' | 'em_analise' | 'recusado' | 'bloqueado' | 'nao_pedido' | 'desconhecido';

export interface TemplateInfo {
    name: string;
    state: TemplateState;
    /** Categoria que a Meta deu (UTILITY é a mais barata; MARKETING custa bem mais). */
    category: string | null;
    /** Texto aprovado, com {{1}}, {{2}}... */
    body: string | null;
}

export function stateOf(status: string): TemplateState {
    if (status === 'APPROVED') return 'aprovado';
    if (status === 'PENDING' || status === 'IN_APPEAL') return 'em_analise';
    if (status === 'REJECTED') return 'recusado';
    return 'bloqueado';
}

/** Situação dos 3 modelos na Meta. Sem resposta da Meta, todos ficam "desconhecido". */
export async function templateStates(provider: MetaProvider | null): Promise<Record<NoticeKind, TemplateInfo>> {
    const list = provider ? await provider.listTemplates() : null;
    const out = {} as Record<NoticeKind, TemplateInfo>;
    for (const kind of NOTICE_KINDS) {
        const name = TEMPLATE_NAME[kind];
        if (!list) {
            out[kind] = { name, state: 'desconhecido', category: null, body: null };
            continue;
        }
        const t = list.find(x => x.name === name && x.language === TEMPLATE_LANGUAGE);
        out[kind] = t
            ? { name, state: stateOf(t.status), category: t.category || null, body: t.body }
            : { name, state: 'nao_pedido', category: null, body: null };
    }
    return out;
}

/** Texto que vai sair: o aprovado pela Meta (se tiver) ou o que foi pedido. */
function bodyFor(kind: NoticeKind, tpl: TemplateInfo | undefined, companyName: string): string {
    return tpl?.state === 'aprovado' && tpl.body ? tpl.body : templateBody(kind, companyName);
}

/** "Pedir aprovação à Meta": cria os modelos que ainda não existem na conta. */
export async function requestTemplates(userId: string): Promise<{ ok: boolean; created: NoticeKind[]; error?: string }> {
    const settings = await getNoticeSettings(userId);
    if (!settings.companyName.trim()) return { ok: false, created: [], error: 'Escreva e salve o nome da empresa primeiro: ele vai no texto das mensagens.' };
    const provider = providerFor(await officialNumber(userId));
    if (!provider) return { ok: false, created: [], error: 'Conecte o número oficial (API da Meta) primeiro.' };
    const states = await templateStates(provider);
    if (NOTICE_KINDS.some(k => states[k].state === 'desconhecido')) {
        return { ok: false, created: [], error: 'Não consegui falar com a Meta agora. Tente de novo em alguns minutos.' };
    }
    const created: NoticeKind[] = [];
    const errors: string[] = [];
    for (const kind of NOTICE_KINDS) {
        if (states[kind].state !== 'nao_pedido') continue;
        const r = await provider.createTemplate(TEMPLATE_NAME[kind], 'UTILITY', TEMPLATE_LANGUAGE, [
            { type: 'BODY', text: templateBody(kind, settings.companyName), example: { body_text: [TEMPLATE_EXAMPLE[kind]] } },
        ]);
        if (r.success) created.push(kind);
        else errors.push(`${NOTICE_LABEL[kind]}: ${r.error || 'a Meta recusou'}`);
    }
    console.log(`[DELIVERY_NOTICES] Usuário ${userId} pediu aprovação dos modelos | criados=${created.join(', ') || 'nenhum'} | erros=${errors.length}`);
    if (errors.length) return { ok: false, created, error: `A Meta não aceitou: ${errors.join(' · ')}`.slice(0, 400) };
    return { ok: true, created };
}

/** Confere a configuração antes de salvar. Devolve o problema em português, ou null. */
export async function settingsProblem(userId: string, s: NoticeSettings): Promise<string | null> {
    const kindsOn = NOTICE_KINDS.filter(k => s.on[k]);
    if (!kindsOn.length) return null;
    if (!s.companyName.trim()) return 'Escreva o nome da empresa (ele aparece nas mensagens).';
    const official = await officialNumber(userId);
    if (!official) return 'Conecte o número oficial (API da Meta) antes de ligar os avisos.';
    const states = await templateStates(providerFor(official));
    for (const kind of kindsOn) {
        const st = states[kind].state;
        if (st === 'desconhecido') return 'Não consegui confirmar com a Meta se as mensagens estão aprovadas. Tente de novo em alguns minutos.';
        if (st !== 'aprovado') return `A mensagem "${NOTICE_LABEL[kind]}" ainda não foi aprovada pela Meta. Ligue quando aparecer "Aprovada".`;
    }
    return null;
}

export async function saveNoticeSettings(userId: string, s: NoticeSettings): Promise<void> {
    const row: Record<string, unknown> = {
        user_id: userId,
        company_name: s.companyName.trim() || null,
        alert_owner: s.alertOwner,
        updated_at: new Date().toISOString(),
    };
    for (const kind of NOTICE_KINDS) row[ON_COLS[kind]] = s.on[kind];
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

/** Número para avisar o dono: o da Evolution conectado (como os avisos de venda); senão outro conectado. */
async function ownerChannel(userId: string): Promise<AlertChannel | null> {
    const { data } = await db().from('whatsapp_instances').select('id, user_id, instance_name, provider_type, status').eq('user_id', userId).neq('provider_type', 'INSTAGRAM');
    const connected = (data || []).filter(x => x.status === 'connected');
    const pick = connected.find(x => x.provider_type !== 'META') || connected[0];
    return pick ? { id: pick.id, user_id: pick.user_id, instance_name: pick.instance_name, provider_type: pick.provider_type } : null;
}

async function alertOwnerFailure(userId: string, s: NoticeSettings, order: OrderRow, raw: string): Promise<boolean> {
    const { data: profile } = await db().from('profiles').select('notification_whatsapp').eq('id', userId).maybeSingle();
    if (!profile?.notification_whatsapp) return false;
    const channel = await ownerChannel(userId);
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
            ? 'A cliente vai receber a mensagem para remarcar pelo número oficial.'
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
interface UserCtx {
    settings: NoticeSettings;
    autoUpdate: boolean;
    official: OfficialNumber | null;
    provider: MetaProvider | null;
    templates: Record<NoticeKind, TemplateInfo> | null;
}

/** No máximo isso por rodada (o cron roda a cada 5 minutos): espalha os envios. */
export const MAX_PER_RUN = 15;
const KIND_ORDER: Record<NoticeKind, number> = { nao_entregue: 0, dia_entrega: 1, agendado: 2 };
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
/** Erro da Meta de conversa fechada (mais de 24 horas sem a cliente escrever). */
const WINDOW_CLOSED = /131047|re-engagement|24 ?hours?/i;

async function loadUserCtx(userId: string): Promise<UserCtx> {
    const settings = await getNoticeSettings(userId);
    const { data: hook } = await db().from('logzz_webhooks').select('auto_update').eq('user_id', userId).maybeSingle();
    const official = await officialNumber(userId);
    return { settings, autoUpdate: !!hook?.auto_update, official, provider: providerFor(official), templates: null };
}

async function finish(id: string, status: 'enviado' | 'falhou' | 'pulado', detail: string | null, sentAt?: string) {
    const patch: Record<string, unknown> = { status, detail };
    if (sentAt) patch.sent_at = sentAt;
    await db().from('delivery_notices').update(patch).eq('id', id);
}

/** A cliente escreveu para este número nas últimas 24 horas? (aí a mensagem normal é grátis) */
export async function windowOpen(contactId: string, instanceId: string, now: Date): Promise<boolean> {
    const { data } = await db().from('messages').select('created_at')
        .eq('contact_id', contactId).eq('instance_id', instanceId).eq('from_me', false)
        .order('created_at', { ascending: false }).limit(1).maybeSingle();
    return isWithinServiceWindow((data as { created_at?: string } | null)?.created_at, now);
}

export type Via = 'gratis' | 'modelo';

/**
 * Manda o aviso: conversa aberta → mensagem normal (grátis); senão → modelo aprovado (pago).
 * Devolve o que saiu, ou o motivo de não ter saído.
 */
export async function deliver(a: {
    official: OfficialNumber;
    provider: MetaProvider | null;
    tpl: TemplateInfo | undefined;
    templateName: string;
    jid: string;
    params: string[];
    text: string;
    open: boolean;
}): Promise<{ ok: true; via: Via; messageId?: string; waId?: string } | { ok: false; error: string }> {
    if (a.open) {
        const r = await MessageService.send(a.official.id, a.jid, a.text);
        if (r.success) return { ok: true, via: 'gratis', messageId: r.messageId };
        if (!WINDOW_CLOSED.test(r.error || '')) return { ok: false, error: r.error || 'erro desconhecido' };
    }
    if (a.tpl?.state !== 'aprovado') return { ok: false, error: 'a mensagem ainda não foi aprovada pela Meta e a cliente não falou com você nas últimas 24 horas' };
    if (!a.provider) return { ok: false, error: 'número oficial sem conexão com a Meta' };
    const r = await a.provider.sendTemplate(a.jid, a.templateName, TEMPLATE_LANGUAGE, [
        { type: 'body', parameters: a.params.map(text => ({ type: 'text', text })) },
    ]);
    return r.success ? { ok: true, via: 'modelo', messageId: r.message_id, waId: r.wa_id } : { ok: false, error: r.error || 'erro desconhecido' };
}

const VIA_DETAIL: Record<Via, string> = {
    gratis: 'Mensagem comum: a cliente falou com você nas últimas 24 horas.',
    modelo: 'Pelo modelo da Meta (pago).',
};

/**
 * Grava uma mensagem automática na conversa da cliente (aparece no Chat ao Vivo).
 * Vai como ai_generated: não foi o dono que digitou, então a IA continua
 * respondendo quando a cliente escrever (senão ela esperava 10 minutos calada).
 * Nunca lança erro.
 */
export async function recordInChat(userId: string, instanceId: string, contactId: string, text: string, messageId: string | undefined, payload: Record<string, unknown>) {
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
            ai_generated: true,
            payload,
        });
    } catch (err) {
        console.error('[DELIVERY_NOTICES] Mensagem enviada, mas não foi gravada na conversa:', err instanceof Error ? err.message : err);
    }
}

export interface RunResult { sent: number; free: number; paid: number; skipped: number; failed: number; later: number; waiting: number; note?: string }

/**
 * Cron (a cada 5 minutos): manda os avisos da fila que já estão na hora.
 * Só entre 8h e 21h. Confere tudo de novo antes de cada mensagem.
 */
export async function processDueNotices(opts: { now?: Date; pauseMs?: () => number } = {}): Promise<RunResult> {
    const now = opts.now || new Date();
    const pauseMs = opts.pauseMs || (() => 4000 + Math.floor(Math.random() * 4000));
    const res: RunResult = { sent: 0, free: 0, paid: 0, skipped: 0, failed: 0, later: 0, waiting: 0 };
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
        if (!ctx.official) {
            await finish(n.id, 'pulado', 'Sem número oficial (API da Meta) conectado.');
            res.skipped++;
            continue;
        }
        if (ctx.official.status !== 'connected') {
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
        const jid = noticeJid(contact?.whatsapp_id, order.customer_phone);
        const fromInstagram = !!contact?.whatsapp_id?.endsWith('@instagram');
        if (fromInstagram && !jid) {
            await finish(n.id, 'pulado', 'Cliente do Instagram sem WhatsApp no pedido.');
            res.skipped++;
            continue;
        }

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
            hasJid: !!jid,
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

        if (!ctx.templates) ctx.templates = await templateStates(ctx.provider);
        const tpl = ctx.templates[n.kind];
        const params = templateParams(n.kind, {
            nome: order.customer_name || contact!.name,
            produto: order.product_name,
            valor: formatBRL(order.total_price),
            dia: n.ref || order.delivery_date,
        });
        const text = fillTemplate(bodyFor(n.kind, tpl, ctx.settings.companyName), params);
        const open = await windowOpen(contact!.id, ctx.official.id, now);
        if (!open && tpl.state === 'desconhecido') {
            // A Meta não respondeu agora: o aviso volta para a fila e sai na próxima rodada.
            await db().from('delivery_notices').update({ status: 'pendente', sent_at: null, detail: 'Não consegui falar com a Meta; tento de novo em alguns minutos.' }).eq('id', n.id);
            res.waiting++;
            continue;
        }
        if (res.sent > 0) await sleep(pauseMs());
        const out = await deliver({
            official: ctx.official,
            provider: ctx.provider,
            tpl,
            templateName: TEMPLATE_NAME[n.kind],
            jid: jid!,
            params,
            text,
            open,
        });
        if (!out.ok) {
            await finish(n.id, 'falhou', `Não saiu: ${out.error}`.slice(0, 200));
            res.failed++;
            continue;
        }
        await recordInChat(n.user_id, ctx.official.id, contact!.id, fromInstagram ? `(Enviado no WhatsApp) ${text}` : text, out.messageId, { source: 'delivery_notice', kind: n.kind, via: out.via });
        await finish(n.id, 'enviado', VIA_DETAIL[out.via], new Date().toISOString());
        res.sent++;
        if (out.via === 'gratis') res.free++;
        else res.paid++;
        console.log(`[DELIVERY_NOTICES] "${NOTICE_LABEL[n.kind]}" enviado (pedido ${order.id}) | ${out.via === 'gratis' ? 'grátis' : 'modelo pago'}.`);
    }

    // Histórico: não fica para sempre.
    await db().from('delivery_notices').delete().neq('status', 'pendente').lt('created_at', new Date(now.getTime() - 120 * 86_400_000).toISOString());
    return res;
}

const lastTest = new Map<string, number>();

/** O dono escreveu para o número oficial nas últimas 24 horas? (aí o teste sai de graça) */
export async function ownerWindowOpen(userId: string, instanceId: string, ownerPhone: string): Promise<boolean> {
    const key = phoneKey(ownerPhone);
    if (!key) return false;
    const { data: contacts } = await db().from('contacts').select('id, phone').eq('user_id', userId).ilike('phone', `%${key.slice(-8)}`).limit(5);
    const ids = ((contacts || []) as { id: string; phone: string | null }[]).filter(c => phoneKey(c.phone) === key).map(c => c.id);
    for (const id of ids) if (await windowOpen(id, instanceId, new Date())) return true;
    return false;
}

/** "Testar no meu número": manda o aviso, com dados de exemplo, para o WhatsApp de avisos do dono. */
export async function sendTestNotice(userId: string, kind: NoticeKind): Promise<{ ok: boolean; via?: Via; error?: string }> {
    const last = lastTest.get(userId) || 0;
    if (Date.now() - last < 10_000) return { ok: false, error: 'Espere alguns segundos antes de testar de novo.' };
    const { data: profile } = await db().from('profiles').select('notification_whatsapp').eq('id', userId).maybeSingle();
    if (!profile?.notification_whatsapp) return { ok: false, error: 'Cadastre o seu WhatsApp de avisos em Configurações primeiro.' };
    const official = await officialNumber(userId);
    if (!official) return { ok: false, error: 'Conecte o número oficial (API da Meta) primeiro.' };
    if (official.status !== 'connected') return { ok: false, error: 'O número oficial está desconectado.' };

    lastTest.set(userId, Date.now());
    const settings = await getNoticeSettings(userId);
    const provider = providerFor(official);
    const templates = await templateStates(provider);
    const tpl = templates[kind];
    const { data: lastOrder } = await db().from('orders').select('product_name, total_price').eq('user_id', userId)
        .order('created_at', { ascending: false }).limit(1).maybeSingle();
    const params = templateParams(kind, {
        nome: 'Maria',
        produto: lastOrder?.product_name || 'Produto de exemplo',
        valor: formatBRL(lastOrder?.total_price) || 'R$ 197,00',
        dia: addDays(spToday(), 1),
    });
    const out = await deliver({
        official,
        provider,
        tpl,
        templateName: TEMPLATE_NAME[kind],
        jid: toWhatsAppJid(profile.notification_whatsapp),
        params,
        text: fillTemplate(bodyFor(kind, tpl, settings.companyName), params),
        open: await ownerWindowOpen(userId, official.id, profile.notification_whatsapp),
    });
    if (out.ok) return { ok: true, via: out.via };
    if (tpl.state !== 'aprovado') {
        return { ok: false, error: 'A Meta ainda não aprovou esta mensagem. Para testar antes, mande um "oi" do seu celular para o número oficial e clique de novo: aí o teste vai como mensagem comum, sem precisar do modelo.' };
    }
    return { ok: false, error: `O teste não saiu: ${out.error}`.slice(0, 200) };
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

const firstNameOf = (name: string | null | undefined) => String(name || '').trim().split(/\s+/)[0] || 'Cliente';

export async function recentNotices(userId: string, limit = 20): Promise<RecentNotice[]> {
    const { data } = await db().from('delivery_notices')
        .select('kind, ref, status, detail, scheduled_for, sent_at, created_at, orders(customer_name, product_name)')
        .eq('user_id', userId).order('created_at', { ascending: false }).limit(limit);
    return ((data || []) as unknown as (Omit<RecentNotice, 'cliente' | 'produto'> & { orders: { customer_name: string | null; product_name: string | null } | null })[])
        .map(({ orders, ...r }) => ({ ...r, cliente: firstNameOf(orders?.customer_name), produto: orders?.product_name || null }));
}

export interface NoticeOverview {
    settings: NoticeSettings;
    hasWebhook: boolean;
    autoUpdate: boolean;
    ownerPhoneSet: boolean;
    official: { name: string; connected: boolean } | null;
    /** Cada mensagem: situação na Meta e o texto com dados de exemplo. */
    templates: Record<NoticeKind, TemplateInfo & { preview: string }>;
    recent: RecentNotice[];
}

export async function noticeOverview(userId: string): Promise<NoticeOverview> {
    const [settings, hook, profile, recent, official] = await Promise.all([
        getNoticeSettings(userId),
        db().from('logzz_webhooks').select('auto_update').eq('user_id', userId).maybeSingle().then(r => r.data),
        db().from('profiles').select('notification_whatsapp').eq('id', userId).maybeSingle().then(r => r.data),
        recentNotices(userId),
        officialNumber(userId),
    ]);
    const states = await templateStates(providerFor(official));
    const templates = {} as NoticeOverview['templates'];
    for (const kind of NOTICE_KINDS) {
        const t: TemplateInfo = official ? states[kind] : { ...states[kind], state: 'nao_pedido' };
        templates[kind] = { ...t, preview: fillTemplate(bodyFor(kind, t, settings.companyName), TEMPLATE_EXAMPLE[kind]) };
    }
    return {
        settings,
        hasWebhook: !!hook,
        autoUpdate: !!hook?.auto_update,
        ownerPhoneSet: !!profile?.notification_whatsapp,
        official: official ? { name: official.name, connected: official.status === 'connected' } : null,
        templates,
        recent,
    };
}
