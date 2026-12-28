/**
 * Pedido de avaliação no Google, pelo número oficial (API da Meta):
 * configuração, fila, envio, teste e modelo. Começa desligado.
 * - Automático: X dias depois de o pedido virar "entregue" ou "pago" (o banco
 *   anota quando, em orders.concluded_at), só para o que concluiu depois de ligar.
 * - Manual: botão na conversa (serve para orçamento e serviço, sem pedido).
 * - Igual para todo mundo: o Google proíbe escolher só quem gostou e dar brinde.
 * - Só para quem já conversou com a loja pelo CRM, no máximo 1 a cada 90 dias,
 *   nunca para quem pediu para não receber, e só das 8h às 21h (o automático).
 */
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { phoneKey, toWhatsAppJid } from '@/services/whatsapp/rules';
import { isDoNotContact } from '@/services/lgpd/do-not-contact';
import {
    MAX_PER_RUN, deliver, officialNumber, ownerWindowOpen, providerFor, recordInChat, stateOf, windowOpen,
    type OfficialNumber, type RunResult, type TemplateInfo, type Via,
} from '@/services/delivery/notices';
import { fillTemplate, isSendHour, nextSendTime } from '@/services/delivery/notice-text';
import { CONTACT_COLS, findContactByPhone, type ContactRow } from '@/services/payments/reminders';
import {
    DEFAULT_DELAY_DAYS, DELAY_DAYS, REVIEW_EXAMPLE, REVIEW_LANGUAGE, REVIEW_TEMPLATE,
    isGoogleReviewLink, reviewBody, reviewParams, type ReviewDelay,
} from './review-text';

const db = () => getSupabaseAdmin();

const DAY = 86_400_000;
/** Uma pessoa recebe no máximo um pedido de avaliação nesse intervalo. */
const REPEAT_DAYS = 90;
/** Pedido parado na fila por mais tempo que isso não sai mais. */
const MAX_LATE_MS = 3 * DAY;
const DONE_STATUSES = ['entregue', 'pago'];

export interface ReviewSettings {
    enabled: boolean;
    delayDays: ReviewDelay;
    /** Vai fixo no texto do modelo da Meta. */
    companyName: string;
    reviewLink: string;
    /** Só pedidos concluídos depois disso entram no automático. */
    enabledAt: string | null;
}

export function reviewSettingsFromRow(row: Record<string, unknown> | null | undefined): ReviewSettings {
    const r = row || {};
    const delay = Number(r.delay_days) as ReviewDelay;
    return {
        enabled: r.enabled === true,
        delayDays: DELAY_DAYS.includes(delay) ? delay : DEFAULT_DELAY_DAYS,
        companyName: typeof r.company_name === 'string' ? r.company_name : '',
        reviewLink: typeof r.review_link === 'string' ? r.review_link : '',
        enabledAt: typeof r.enabled_at === 'string' ? r.enabled_at : null,
    };
}

export async function getReviewSettings(userId: string): Promise<ReviewSettings> {
    const { data } = await db().from('review_settings').select('*').eq('user_id', userId).maybeSingle();
    return reviewSettingsFromRow(data as Record<string, unknown> | null);
}

export async function saveReviewSettings(userId: string, s: Omit<ReviewSettings, 'enabledAt'>, now: Date = new Date()): Promise<void> {
    const before = await getReviewSettings(userId);
    const enabledAt = !s.enabled ? null : before.enabled && before.enabledAt ? before.enabledAt : now.toISOString();
    const { error } = await db().from('review_settings').upsert({
        user_id: userId,
        enabled: s.enabled,
        enabled_at: enabledAt,
        delay_days: s.delayDays,
        company_name: s.companyName.trim() || null,
        review_link: s.reviewLink.trim() || null,
        updated_at: now.toISOString(),
    }, { onConflict: 'user_id' });
    if (error) throw new Error(error.message);
}

/** Situação do modelo do pedido de avaliação na Meta. */
export async function reviewTemplate(official: OfficialNumber | null): Promise<TemplateInfo> {
    const provider = providerFor(official);
    const list = provider ? await provider.listTemplates() : null;
    if (!list) return { name: REVIEW_TEMPLATE, state: official ? 'desconhecido' : 'nao_pedido', category: null, body: null };
    const t = list.find(x => x.name === REVIEW_TEMPLATE && x.language === REVIEW_LANGUAGE);
    return t
        ? { name: REVIEW_TEMPLATE, state: stateOf(t.status), category: t.category || null, body: t.body }
        : { name: REVIEW_TEMPLATE, state: 'nao_pedido', category: null, body: null };
}

const bodyFor = (tpl: TemplateInfo, companyName: string): string =>
    tpl.state === 'aprovado' && tpl.body ? tpl.body : reviewBody(companyName);

const ready = (s: ReviewSettings) => !!s.companyName.trim() && isGoogleReviewLink(s.reviewLink);
const SETUP_FIRST = 'Primeiro configure em Pedidos → Avaliação no Google: nome da empresa e link de avaliação.';

/** "Pedir aprovação à Meta": cria o modelo se ainda não existir. */
export async function requestReviewTemplate(userId: string): Promise<{ ok: boolean; error?: string }> {
    const settings = await getReviewSettings(userId);
    if (!settings.companyName.trim()) return { ok: false, error: 'Escreva e salve o nome da empresa primeiro: ele vai no texto da mensagem.' };
    const official = await officialNumber(userId);
    const provider = providerFor(official);
    if (!provider) return { ok: false, error: 'Conecte o número oficial (API da Meta) primeiro.' };
    const tpl = await reviewTemplate(official);
    if (tpl.state === 'desconhecido') return { ok: false, error: 'Não consegui falar com a Meta agora. Tente de novo em alguns minutos.' };
    if (tpl.state !== 'nao_pedido') return { ok: true };
    const r = await provider.createTemplate(REVIEW_TEMPLATE, 'UTILITY', REVIEW_LANGUAGE, [
        { type: 'BODY', text: reviewBody(settings.companyName), example: { body_text: [REVIEW_EXAMPLE] } },
    ]);
    console.log(`[AVALIACAO] Usuário ${userId} pediu aprovação do modelo | ok=${r.success}`);
    return r.success ? { ok: true } : { ok: false, error: `A Meta não aceitou: ${r.error || 'sem explicação'}`.slice(0, 400) };
}

/* ─── Quem pode receber ─────────────────────────────────────────────────── */

/** Endereço de WhatsApp da pessoa; null se a conversa não tiver um número de verdade. */
export function reviewJid(whatsappId: string | null | undefined, phone: string | null | undefined): string | null {
    if (whatsappId?.endsWith('@s.whatsapp.net')) return whatsappId;
    const digits = (phone || '').replace(/\D/g, '');
    // Número com mais de 13 dígitos é código interno do WhatsApp, não telefone.
    return digits.length >= 10 && digits.length <= 13 ? toWhatsAppJid(digits) : null;
}

async function askedRecently(userId: string, contactId: string, now: Date): Promise<string | null> {
    const { data } = await db().from('review_requests').select('sent_at')
        .eq('user_id', userId).eq('contact_id', contactId).eq('status', 'enviado')
        .gte('sent_at', new Date(now.getTime() - REPEAT_DAYS * DAY).toISOString())
        .order('sent_at', { ascending: false }).limit(1);
    return ((data || []) as { sent_at: string }[])[0]?.sent_at || null;
}

async function optedOut(userId: string, contact: ContactRow, jid: string): Promise<boolean> {
    return contact.ai_tag === 'OPT_OUT' || await isDoNotContact(db(), userId, contact.phone || jid);
}

/* ─── Fila (cron) ───────────────────────────────────────────────────────── */

/** Põe na fila os pedidos concluídos (uma vez só cada um). Nunca lança erro. */
export async function enqueueReviewRequests(now: Date = new Date()): Promise<void> {
    try {
        const { data, error } = await db().from('review_settings').select('*').eq('enabled', true);
        if (error) return;
        for (const row of (data || []) as (Record<string, unknown> & { user_id: string })[]) {
            const s = reviewSettingsFromRow(row);
            // Só o que concluiu depois de ligar; e nada velho demais para ainda fazer sentido.
            const since = Math.max(Date.parse(s.enabledAt || '') || now.getTime(), now.getTime() - (s.delayDays * DAY + MAX_LATE_MS));
            const { data: orders } = await db().from('orders').select('id, contact_id, concluded_at')
                .eq('user_id', row.user_id).in('status', DONE_STATUSES).gte('concluded_at', new Date(since).toISOString())
                .order('concluded_at', { ascending: true }).limit(500);
            const rows = ((orders || []) as { id: string; contact_id: string | null; concluded_at: string }[]).map(o => ({
                user_id: row.user_id,
                order_id: o.id,
                contact_id: o.contact_id,
                scheduled_for: nextSendTime(new Date(Date.parse(o.concluded_at) + s.delayDays * DAY)).toISOString(),
            }));
            if (!rows.length) continue;
            const { error: e } = await db().from('review_requests').upsert(rows, { onConflict: 'order_id', ignoreDuplicates: true });
            if (e) console.error('[AVALIACAO] Não consegui pôr na fila:', e.message);
        }
    } catch (err) {
        console.error('[AVALIACAO] Erro ao montar a fila:', err instanceof Error ? err.message : err);
    }
}

interface DueRequest { id: string; user_id: string; order_id: string | null; scheduled_for: string }
interface OrderRow { id: string; status: string; contact_id: string | null; customer_name: string | null; customer_phone: string | null; product_name: string | null }
interface UserCtx { settings: ReviewSettings; official: OfficialNumber | null; tpl: TemplateInfo | null }

async function finish(id: string, status: 'enviado' | 'falhou' | 'pulado', detail: string | null, extra: Record<string, unknown> = {}) {
    await db().from('review_requests').update({ status, detail, ...extra }).eq('id', id);
}

const VIA_DETAIL: Record<Via, string> = {
    gratis: 'Mensagem comum: a pessoa falou com você nas últimas 24 horas.',
    modelo: 'Pelo modelo da Meta (pago).',
};

/**
 * Cron (a cada 5 minutos, junto com os avisos de entrega): monta a fila e manda
 * o que já está na hora. Confere tudo de novo antes de cada mensagem.
 */
export async function processDueReviewRequests(opts: { now?: Date; pauseMs?: () => number } = {}): Promise<RunResult> {
    const now = opts.now || new Date();
    const pauseMs = opts.pauseMs || (() => 4000 + Math.floor(Math.random() * 4000));
    const res: RunResult = { sent: 0, free: 0, paid: 0, skipped: 0, failed: 0, later: 0, waiting: 0 };
    if (!isSendHour(now)) return { ...res, note: 'Fora do horário (só das 8h às 21h).' };

    // Envio que parou no meio (o servidor reiniciou).
    await db().from('review_requests').update({ status: 'falhou', detail: 'O envio foi interrompido; confira a conversa.' })
        .eq('status', 'enviando').lt('sent_at', new Date(now.getTime() - 15 * 60_000).toISOString());

    await enqueueReviewRequests(now);

    const { data, error } = await db().from('review_requests').select('id, user_id, order_id, scheduled_for')
        .eq('status', 'pendente').lte('scheduled_for', now.toISOString()).order('scheduled_for', { ascending: true }).limit(100);
    if (error) {
        // Banco ainda sem a tabela (antes da migração): nada a fazer.
        if (/does not exist|schema cache/i.test(error.message)) return { ...res, note: 'Pedido de avaliação ainda não ativado no banco.' };
        throw new Error(error.message);
    }

    const users = new Map<string, UserCtx>();
    const skip = async (n: DueRequest, detail: string) => { await finish(n.id, 'pulado', detail, { sent_at: null }); res.skipped++; };

    for (const n of (data || []) as DueRequest[]) {
        if (res.sent >= MAX_PER_RUN) break;
        let ctx = users.get(n.user_id);
        if (!ctx) {
            ctx = { settings: await getReviewSettings(n.user_id), official: await officialNumber(n.user_id), tpl: null };
            users.set(n.user_id, ctx);
        }
        if (!ctx.settings.enabled) { await skip(n, 'O pedido de avaliação foi desligado.'); continue; }
        if (now.getTime() - Date.parse(n.scheduled_for) > MAX_LATE_MS) { await skip(n, 'Ficou parado mais de 3 dias.'); continue; }
        if (!ready(ctx.settings)) { await skip(n, 'Falta o nome da empresa ou o link de avaliação.'); continue; }
        if (!ctx.official) { await skip(n, 'Sem número oficial (API da Meta) conectado.'); continue; }
        if (ctx.official.status !== 'connected') { res.waiting++; continue; }

        // Pega para esta rodada; se outra rodada já pegou, pula.
        const { data: claimed } = await db().from('review_requests')
            .update({ status: 'enviando', sent_at: new Date().toISOString() }).eq('id', n.id).eq('status', 'pendente').select('id');
        if (!claimed?.length) continue;

        const { data: orderData } = await db().from('orders')
            .select('id, status, contact_id, customer_name, customer_phone, product_name')
            .eq('id', n.order_id).eq('user_id', n.user_id).maybeSingle();
        const order = orderData as OrderRow | null;
        if (!order) { await skip(n, 'O pedido foi apagado.'); continue; }
        if (!DONE_STATUSES.includes(order.status)) { await skip(n, 'O pedido não está mais como entregue ou pago.'); continue; }

        const { data: linked } = order.contact_id
            ? await db().from('contacts').select(CONTACT_COLS).eq('id', order.contact_id).eq('user_id', n.user_id).maybeSingle()
            : { data: null };
        let contact = (linked as ContactRow | null) || null;
        if (!contact && phoneKey(order.customer_phone)) contact = await findContactByPhone(n.user_id, order.customer_phone as string);
        if (!contact) { await skip(n, 'Essa pessoa nunca conversou com você pelo CRM.'); continue; }

        const jid = reviewJid(contact.whatsapp_id, contact.phone || order.customer_phone);
        if (!jid) { await skip(n, 'Essa pessoa não tem número de WhatsApp.'); continue; }
        if (await optedOut(n.user_id, contact, jid)) { await skip(n, 'Essa pessoa pediu para não receber mensagens.'); continue; }
        if (contact.ai_tag === 'HUMANO') { await skip(n, 'A conversa está com uma pessoa da equipe.'); continue; }
        if (await askedRecently(n.user_id, contact.id, now)) { await skip(n, 'Essa pessoa já recebeu um pedido de avaliação há pouco.'); continue; }

        if (!ctx.tpl) ctx.tpl = await reviewTemplate(ctx.official);
        const params = reviewParams({ nome: order.customer_name || contact.name, produto: order.product_name, link: ctx.settings.reviewLink });
        const text = fillTemplate(bodyFor(ctx.tpl, ctx.settings.companyName), params);
        const open = await windowOpen(contact.id, ctx.official.id, now);
        if (!open && (ctx.tpl.state === 'desconhecido' || ctx.tpl.state === 'em_analise')) {
            await db().from('review_requests').update({ status: 'pendente', sent_at: null, detail: 'Esperando a Meta (mensagem em análise ou sem resposta).' }).eq('id', n.id);
            res.waiting++;
            continue;
        }

        if (res.sent > 0) await new Promise(r => setTimeout(r, pauseMs()));
        const out = await deliver({ official: ctx.official, provider: providerFor(ctx.official), tpl: ctx.tpl, templateName: REVIEW_TEMPLATE, jid, params, text, open });
        if (!out.ok) {
            await finish(n.id, 'falhou', `Não saiu: ${out.error}`.slice(0, 200));
            res.failed++;
            continue;
        }
        await recordInChat(n.user_id, ctx.official.id, contact.id, text, out.messageId, { source: 'review_request', via: out.via });
        await finish(n.id, 'enviado', VIA_DETAIL[out.via], { sent_at: new Date().toISOString(), contact_id: contact.id });
        res.sent++;
        if (out.via === 'gratis') res.free++;
        else res.paid++;
        console.log(`[AVALIACAO] Pedido de avaliação enviado (pedido ${order.id}) | ${out.via === 'gratis' ? 'grátis' : 'modelo pago'}.`);
    }

    // Histórico: não fica para sempre (mas cobre o intervalo de 90 dias).
    await db().from('review_requests').delete().neq('status', 'pendente').lt('created_at', new Date(now.getTime() - 120 * DAY).toISOString());
    return res;
}

/* ─── Botão na conversa ─────────────────────────────────────────────────── */

const sending = new Set<string>();

/** O dono (ou atendente) pede a avaliação para uma conversa, na hora. */
export async function sendReviewRequestNow(userId: string, contactId: string, senderName?: string, now: Date = new Date()): Promise<{ ok: true; via: Via } | { ok: false; error: string }> {
    const settings = await getReviewSettings(userId);
    if (!ready(settings)) return { ok: false, error: SETUP_FIRST };
    const official = await officialNumber(userId);
    if (!official) return { ok: false, error: 'Conecte o número oficial (API da Meta) primeiro.' };
    if (official.status !== 'connected') return { ok: false, error: 'O número oficial está desconectado.' };

    const { data: row } = await db().from('contacts').select(CONTACT_COLS).eq('id', contactId).eq('user_id', userId).maybeSingle();
    const contact = row as ContactRow | null;
    if (!contact) return { ok: false, error: 'Conversa não encontrada.' };
    const jid = reviewJid(contact.whatsapp_id, contact.phone);
    if (!jid) return { ok: false, error: 'Essa conversa não tem um número de WhatsApp.' };
    if (await optedOut(userId, contact, jid)) return { ok: false, error: 'Essa pessoa pediu para não receber mensagens.' };
    const asked = await askedRecently(userId, contact.id, now);
    if (asked) {
        const day = new Date(asked).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' });
        return { ok: false, error: `Essa pessoa já recebeu um pedido de avaliação em ${day}. Dá para pedir de novo depois de ${REPEAT_DAYS} dias.` };
    }
    if (sending.has(contact.id)) return { ok: false, error: 'Já estou enviando. Espere um instante.' };
    sending.add(contact.id);
    try {
        // Se tiver um pedido concluído, cita o produto; senão, "o nosso atendimento".
        const { data: last } = await db().from('orders').select('product_name')
            .eq('user_id', userId).eq('contact_id', contact.id).in('status', DONE_STATUSES)
            .order('created_at', { ascending: false }).limit(1).maybeSingle();
        const tpl = await reviewTemplate(official);
        const params = reviewParams({ nome: contact.name, produto: (last as { product_name?: string | null } | null)?.product_name || null, link: settings.reviewLink });
        const text = fillTemplate(bodyFor(tpl, settings.companyName), params);
        const open = await windowOpen(contact.id, official.id, now);
        if (!open && tpl.state !== 'aprovado') {
            return { ok: false, error: 'A Meta ainda não aprovou a mensagem. Sem a aprovação, ela só sai para quem falou com o número oficial nas últimas 24 horas.' };
        }
        const out = await deliver({ official, provider: providerFor(official), tpl, templateName: REVIEW_TEMPLATE, jid, params, text, open });
        if (!out.ok) return { ok: false, error: `Não saiu: ${out.error}`.slice(0, 200) };

        await recordInChat(userId, official.id, contact.id, text, out.messageId, {
            source: 'review_request', via: out.via, manual: true, ...(senderName ? { sender_name: senderName } : {}),
        });
        const { error } = await db().from('review_requests').insert({
            user_id: userId, contact_id: contact.id, scheduled_for: now.toISOString(), status: 'enviado',
            sent_at: now.toISOString(), detail: `Pedido na conversa. ${VIA_DETAIL[out.via]}`,
        });
        if (error) console.error('[AVALIACAO] Enviado, mas não entrou no histórico:', error.message);
        console.log(`[AVALIACAO] Pedido enviado pela conversa (usuário ${userId}) | ${out.via === 'gratis' ? 'grátis' : 'modelo pago'}.`);
        return { ok: true, via: out.via };
    } finally {
        sending.delete(contact.id);
    }
}

/* ─── Tela ──────────────────────────────────────────────────────────────── */

const lastTest = new Map<string, number>();

/** "Testar no meu número": manda a mensagem, com dados de exemplo, para o WhatsApp de avisos do dono. */
export async function sendTestReview(userId: string): Promise<{ ok: boolean; via?: Via; error?: string }> {
    if (Date.now() - (lastTest.get(userId) || 0) < 10_000) return { ok: false, error: 'Espere alguns segundos antes de testar de novo.' };
    const settings = await getReviewSettings(userId);
    if (!ready(settings)) return { ok: false, error: 'Salve o nome da empresa e o link de avaliação antes de testar.' };
    const { data: profile } = await db().from('profiles').select('notification_whatsapp').eq('id', userId).maybeSingle();
    if (!profile?.notification_whatsapp) return { ok: false, error: 'Cadastre o seu WhatsApp de avisos em Configurações primeiro.' };
    const official = await officialNumber(userId);
    if (!official) return { ok: false, error: 'Conecte o número oficial (API da Meta) primeiro.' };
    if (official.status !== 'connected') return { ok: false, error: 'O número oficial está desconectado.' };

    lastTest.set(userId, Date.now());
    const tpl = await reviewTemplate(official);
    const params = reviewParams({ nome: 'Maria', produto: 'Produto de exemplo', link: settings.reviewLink });
    const out = await deliver({
        official,
        provider: providerFor(official),
        tpl,
        templateName: REVIEW_TEMPLATE,
        jid: toWhatsAppJid(profile.notification_whatsapp),
        params,
        text: fillTemplate(bodyFor(tpl, settings.companyName), params),
        open: await ownerWindowOpen(userId, official.id, profile.notification_whatsapp),
    });
    if (out.ok) return { ok: true, via: out.via };
    if (tpl.state !== 'aprovado') {
        return { ok: false, error: 'A Meta ainda não aprovou esta mensagem. Para testar antes, mande um "oi" do seu celular para o número oficial e clique de novo.' };
    }
    return { ok: false, error: `O teste não saiu: ${out.error}`.slice(0, 200) };
}

export interface RecentReview {
    status: string;
    detail: string | null;
    scheduled_for: string;
    sent_at: string | null;
    cliente: string;
    produto: string | null;
}

export interface ReviewOverview {
    /** false = o banco ainda não tem as tabelas (migração não aplicada). */
    tableReady: boolean;
    settings: ReviewSettings;
    ownerPhoneSet: boolean;
    official: { name: string; connected: boolean } | null;
    template: TemplateInfo & { preview: string };
    recent: RecentReview[];
}

type RecentRow = Omit<RecentReview, 'cliente' | 'produto'> & {
    orders: { customer_name: string | null; product_name: string | null } | null;
    contacts: { name: string | null } | null;
};

export async function reviewOverview(userId: string): Promise<ReviewOverview> {
    const [row, profile, official, recent, pix] = await Promise.all([
        db().from('review_settings').select('*').eq('user_id', userId).maybeSingle(),
        db().from('profiles').select('notification_whatsapp').eq('id', userId).maybeSingle(),
        officialNumber(userId),
        db().from('review_requests').select('status, detail, scheduled_for, sent_at, orders(customer_name, product_name), contacts(name)')
            .eq('user_id', userId).order('created_at', { ascending: false }).limit(20),
        db().from('payment_reminder_settings').select('company_name').eq('user_id', userId).maybeSingle(),
    ]);
    const settings = reviewSettingsFromRow(row.data as Record<string, unknown> | null);
    // Nome da empresa já escrito no lembrete de Pix: aproveita.
    if (!settings.companyName) settings.companyName = (pix.data as { company_name?: string | null } | null)?.company_name || '';
    const tpl = await reviewTemplate(official);
    const example = [REVIEW_EXAMPLE[0], REVIEW_EXAMPLE[1], settings.reviewLink || REVIEW_EXAMPLE[2]];
    return {
        tableReady: !row.error,
        settings,
        ownerPhoneSet: !!profile.data?.notification_whatsapp,
        official: official ? { name: official.name, connected: official.status === 'connected' } : null,
        template: { ...tpl, preview: fillTemplate(bodyFor(tpl, settings.companyName), example) },
        recent: ((recent.data || []) as unknown as RecentRow[]).map(({ orders, contacts, ...r }) => ({
            ...r,
            cliente: String(orders?.customer_name || contacts?.name || '').trim().split(/\s+/)[0] || 'Cliente',
            produto: orders?.product_name || null,
        })),
    };
}
