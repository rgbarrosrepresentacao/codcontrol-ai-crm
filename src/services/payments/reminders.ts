/**
 * Lembrete de Pix/boleto não pago, pelo número oficial (API da Meta):
 * configuração, fila, envio, teste e modelo da Meta. Começa desligado.
 * - Só para pedido que continua sem pagamento (ou que só venceu).
 * - Só das 8h às 21h, 1 vez por pedido e no máximo 1 por dia por pessoa.
 * - Nunca para quem pediu para não receber, nem com a conversa com a equipe.
 * - Se a pessoa falou com o número oficial nas últimas 24 horas, sai como
 *   mensagem comum; senão, pelo modelo aprovado (pago).
 */
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { formatBRL } from '@/services/whatsapp/product-sheet';
import { phoneKey, toWhatsAppJid } from '@/services/whatsapp/rules';
import { ContactService } from '@/services/whatsapp/logistics';
import { isDoNotContact } from '@/services/lgpd/do-not-contact';
import {
    MAX_PER_RUN, deliver, officialNumber, ownerWindowOpen, providerFor, recordInChat, stateOf, windowOpen,
    type OfficialNumber, type TemplateInfo, type Via,
} from '@/services/delivery/notices';
import { fillTemplate, isSendHour, nextSendTime } from '@/services/delivery/notice-text';
import {
    DEFAULT_DELAY, DELAY_OPTIONS, REMINDER_EXAMPLE, REMINDER_LANGUAGE, REMINDER_TEMPLATE,
    looksFakePhone, pickPayLink, reminderBody, reminderParams, type PayProduct, type ReminderDelay,
} from './reminder-text';

const db = () => getSupabaseAdmin();

export interface ReminderSettings {
    enabled: boolean;
    delayMinutes: ReminderDelay;
    /** Vai fixo no texto do modelo da Meta. */
    companyName: string;
}

export function reminderSettingsFromRow(row: Record<string, unknown> | null | undefined): ReminderSettings {
    const r = row || {};
    const delay = Number(r.delay_minutes) as ReminderDelay;
    return {
        enabled: r.enabled === true,
        delayMinutes: DELAY_OPTIONS.includes(delay) ? delay : DEFAULT_DELAY,
        companyName: typeof r.company_name === 'string' ? r.company_name : '',
    };
}

export async function getReminderSettings(userId: string): Promise<ReminderSettings> {
    const { data } = await db().from('payment_reminder_settings').select('*').eq('user_id', userId).maybeSingle();
    return reminderSettingsFromRow(data as Record<string, unknown> | null);
}

export async function saveReminderSettings(userId: string, s: ReminderSettings): Promise<void> {
    const { error } = await db().from('payment_reminder_settings').upsert({
        user_id: userId,
        enabled: s.enabled,
        delay_minutes: s.delayMinutes,
        company_name: s.companyName.trim() || null,
        updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id' });
    if (error) throw new Error(error.message);
}

/** Link de pagamento do produto que a plataforma informou, ou null. Nunca lança erro. */
export async function findPayLink(userId: string, productName: string | null, amount: number | null): Promise<string | null> {
    try {
        const { data } = await db().from('products').select('name, checkout_url, offers, regular_price, promo_price').eq('user_id', userId).limit(200);
        return pickPayLink((data || []) as PayProduct[], productName, amount);
    } catch {
        return null;
    }
}

/**
 * A plataforma avisou que o Pix/boleto foi gerado: põe o lembrete na fila
 * (se a conta ligou). O link secreto de avisos é a única porta de entrada.
 * Nunca lança erro.
 */
export async function queuePaymentReminder(a: { userId: string; orderId: string; contactId: string | null; now?: Date }): Promise<boolean> {
    try {
        const settings = await getReminderSettings(a.userId);
        if (!settings.enabled) return false;
        const now = a.now || new Date();
        const at = nextSendTime(new Date(now.getTime() + settings.delayMinutes * 60_000));
        const { error } = await db().from('payment_reminders').upsert(
            { user_id: a.userId, order_id: a.orderId, contact_id: a.contactId, scheduled_for: at.toISOString() },
            { onConflict: 'order_id', ignoreDuplicates: true },
        );
        if (error) {
            console.error('[PIX_LEMBRETE] Não consegui pôr na fila:', error.message);
            return false;
        }
        return true;
    } catch (err) {
        console.error('[PIX_LEMBRETE] Erro ao pôr na fila:', err instanceof Error ? err.message : err);
        return false;
    }
}

/** Situação do modelo do lembrete na Meta. */
export async function reminderTemplate(official: OfficialNumber | null): Promise<TemplateInfo> {
    const provider = providerFor(official);
    const list = provider ? await provider.listTemplates() : null;
    if (!list) return { name: REMINDER_TEMPLATE, state: official ? 'desconhecido' : 'nao_pedido', category: null, body: null };
    const t = list.find(x => x.name === REMINDER_TEMPLATE && x.language === REMINDER_LANGUAGE);
    return t
        ? { name: REMINDER_TEMPLATE, state: stateOf(t.status), category: t.category || null, body: t.body }
        : { name: REMINDER_TEMPLATE, state: 'nao_pedido', category: null, body: null };
}

const bodyFor = (tpl: TemplateInfo, companyName: string): string =>
    tpl.state === 'aprovado' && tpl.body ? tpl.body : reminderBody(companyName);

/** "Pedir aprovação à Meta": cria o modelo do lembrete se ainda não existir. */
export async function requestReminderTemplate(userId: string): Promise<{ ok: boolean; error?: string }> {
    const settings = await getReminderSettings(userId);
    if (!settings.companyName.trim()) return { ok: false, error: 'Escreva e salve o nome da empresa primeiro: ele vai no texto da mensagem.' };
    const official = await officialNumber(userId);
    const provider = providerFor(official);
    if (!provider) return { ok: false, error: 'Conecte o número oficial (API da Meta) primeiro.' };
    const tpl = await reminderTemplate(official);
    if (tpl.state === 'desconhecido') return { ok: false, error: 'Não consegui falar com a Meta agora. Tente de novo em alguns minutos.' };
    if (tpl.state !== 'nao_pedido') return { ok: true };
    const r = await provider.createTemplate(REMINDER_TEMPLATE, 'UTILITY', REMINDER_LANGUAGE, [
        { type: 'BODY', text: reminderBody(settings.companyName), example: { body_text: [REMINDER_EXAMPLE] } },
    ]);
    console.log(`[PIX_LEMBRETE] Usuário ${userId} pediu aprovação do modelo | ok=${r.success}`);
    return r.success ? { ok: true } : { ok: false, error: `A Meta não aceitou: ${r.error || 'sem explicação'}`.slice(0, 400) };
}

/* ─── Envio da fila (cron) ──────────────────────────────────────────────── */

/** Lembrete parado na fila por mais tempo que isso não sai mais. */
const MAX_LATE_MS = 24 * 3_600_000;

interface DueReminder { id: string; user_id: string; order_id: string; scheduled_for: string }
interface OrderRow {
    id: string;
    status: string;
    contact_id: string | null;
    customer_name: string | null;
    customer_phone: string | null;
    product_name: string | null;
    total_price: number | string | null;
    raw_data: Record<string, unknown> | null;
    created_at: string;
}
export interface ContactRow { id: string; whatsapp_id: string | null; ai_tag: string | null; name: string | null; phone: string | null }
export const CONTACT_COLS = 'id, whatsapp_id, ai_tag, name, phone';

export interface ReminderRun { sent: number; free: number; paid: number; skipped: number; failed: number; later: number; waiting: number; note?: string }

async function finish(id: string, status: 'enviado' | 'falhou' | 'pulado', detail: string | null, extra: Record<string, unknown> = {}) {
    await db().from('payment_reminders').update({ status, detail, ...extra }).eq('id', id);
}

export async function findContactByPhone(userId: string, phone: string): Promise<ContactRow | null> {
    const key = phoneKey(phone);
    if (!key) return null;
    const { data } = await db().from('contacts').select(CONTACT_COLS).eq('user_id', userId)
        .ilike('phone', `%${key.slice(-8)}%`).order('updated_at', { ascending: false }).limit(10);
    return ((data || []) as ContactRow[]).find(c => phoneKey(c.phone) === key) || null;
}

const sameText = (a: string | null, b: string | null) => (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase();

/** Pagou em outra tentativa (gerou outro Pix e pagou)? */
async function paidElsewhere(userId: string, order: OrderRow, phone: string): Promise<boolean> {
    const key = phoneKey(phone);
    if (!key) return false;
    const since = new Date(Date.parse(order.created_at) - 86_400_000).toISOString();
    const { data } = await db().from('orders').select('customer_phone, product_name')
        .eq('user_id', userId).eq('status', 'pago').gte('created_at', since).limit(500);
    return ((data || []) as { customer_phone: string | null; product_name: string | null }[])
        .some(o => phoneKey(o.customer_phone) === key && sameText(o.product_name, order.product_name));
}

/** Motivo para não mandar por causa da situação do pedido, ou null. Pix vencido ainda vale: dá para gerar outro. */
async function orderStateSkip(userId: string, order: OrderRow): Promise<string | null> {
    if (order.status === 'aguardando_pagamento') return null;
    if (order.status === 'pago') return 'A cliente já pagou.';
    if (order.status !== 'cancelado') return 'O pedido mudou de situação.';
    const { data } = await db().from('payment_events').select('kind')
        .eq('user_id', userId).eq('matched_order_id', order.id).order('received_at', { ascending: false }).limit(1).maybeSingle();
    return (data as { kind?: string } | null)?.kind === 'expirado' ? null : 'O pagamento foi recusado ou a compra foi cancelada.';
}

interface UserCtx { settings: ReminderSettings; official: OfficialNumber | null; tpl: TemplateInfo | null }

/**
 * Cron (a cada 5 minutos, junto com os avisos de entrega): manda os lembretes
 * que já estão na hora. Confere tudo de novo antes de cada mensagem.
 */
export async function processDuePaymentReminders(opts: { now?: Date; pauseMs?: () => number } = {}): Promise<ReminderRun> {
    const now = opts.now || new Date();
    const pauseMs = opts.pauseMs || (() => 4000 + Math.floor(Math.random() * 4000));
    const res: ReminderRun = { sent: 0, free: 0, paid: 0, skipped: 0, failed: 0, later: 0, waiting: 0 };
    if (!isSendHour(now)) return { ...res, note: 'Fora do horário (só das 8h às 21h).' };

    // Envio que parou no meio (o servidor reiniciou).
    await db().from('payment_reminders').update({ status: 'falhou', detail: 'O envio foi interrompido; confira a conversa.' })
        .eq('status', 'enviando').lt('sent_at', new Date(now.getTime() - 15 * 60_000).toISOString());

    const { data, error } = await db().from('payment_reminders').select('id, user_id, order_id, scheduled_for')
        .eq('status', 'pendente').lte('scheduled_for', now.toISOString()).order('scheduled_for', { ascending: true }).limit(100);
    if (error) {
        // Banco ainda sem a tabela (antes da migração): nada a fazer.
        if (/does not exist|schema cache/i.test(error.message)) return { ...res, note: 'Lembrete de Pix ainda não ativado no banco.' };
        throw new Error(error.message);
    }

    const users = new Map<string, UserCtx>();
    const skip = async (n: DueReminder, detail: string) => { await finish(n.id, 'pulado', detail, { sent_at: null }); res.skipped++; };

    for (const n of (data || []) as DueReminder[]) {
        if (res.sent >= MAX_PER_RUN) break;
        let ctx = users.get(n.user_id);
        if (!ctx) {
            ctx = { settings: await getReminderSettings(n.user_id), official: await officialNumber(n.user_id), tpl: null };
            users.set(n.user_id, ctx);
        }
        if (!ctx.settings.enabled) { await skip(n, 'O lembrete foi desligado.'); continue; }
        if (now.getTime() - Date.parse(n.scheduled_for) > MAX_LATE_MS) { await skip(n, 'O lembrete ficou parado mais de 1 dia.'); continue; }
        if (!ctx.official) { await skip(n, 'Sem número oficial (API da Meta) conectado.'); continue; }
        if (ctx.official.status !== 'connected') { res.waiting++; continue; }

        // Pega o lembrete para esta rodada; se outra rodada já pegou, pula.
        const { data: claimed } = await db().from('payment_reminders')
            .update({ status: 'enviando', sent_at: new Date().toISOString() }).eq('id', n.id).eq('status', 'pendente').select('id');
        if (!claimed?.length) continue;

        const { data: orderData } = await db().from('orders')
            .select('id, status, contact_id, customer_name, customer_phone, product_name, total_price, raw_data, created_at')
            .eq('id', n.order_id).eq('user_id', n.user_id).maybeSingle();
        const order = orderData as OrderRow | null;
        if (!order) { await skip(n, 'O pedido foi apagado.'); continue; }

        const stateReason = await orderStateSkip(n.user_id, order);
        if (stateReason) { await skip(n, stateReason); continue; }

        const { data: linked } = order.contact_id
            ? await db().from('contacts').select(CONTACT_COLS).eq('id', order.contact_id).eq('user_id', n.user_id).maybeSingle()
            : { data: null };
        let contact = (linked as ContactRow | null) || null;
        const phone = (order.customer_phone || contact?.phone || '').replace(/\D/g, '');
        if (!contact && phone) contact = await findContactByPhone(n.user_id, phone);
        const waId = contact?.whatsapp_id && !contact.whatsapp_id.endsWith('@instagram') ? contact.whatsapp_id : null;

        if (!waId && !phone) { await skip(n, 'O pagamento veio sem o WhatsApp da cliente.'); continue; }
        if (!waId && looksFakePhone(phone)) { await skip(n, 'Parece um número de teste da plataforma.'); continue; }
        if (contact?.ai_tag === 'OPT_OUT') { await skip(n, 'A cliente pediu para não receber mensagens.'); continue; }
        if (contact?.ai_tag === 'HUMANO') { await skip(n, 'A conversa está com uma pessoa da equipe.'); continue; }
        if (await isDoNotContact(db(), n.user_id, phone || waId)) { await skip(n, 'A cliente pediu para não receber mensagens.'); continue; }
        if (phone && await paidElsewhere(n.user_id, order, phone)) { await skip(n, 'A cliente já pagou em outra tentativa.'); continue; }
        if (contact) {
            const { data: recent } = await db().from('payment_reminders').select('id')
                .eq('user_id', n.user_id).eq('contact_id', contact.id).eq('status', 'enviado')
                .gte('sent_at', new Date(now.getTime() - 86_400_000).toISOString()).limit(1);
            if (recent?.length) { await skip(n, 'A cliente já recebeu um lembrete hoje.'); continue; }
        }

        if (!ctx.tpl) ctx.tpl = await reminderTemplate(ctx.official);
        const link = (typeof order.raw_data?.pay_link === 'string' ? order.raw_data.pay_link : null)
            || await findPayLink(n.user_id, order.product_name, order.total_price === null ? null : Number(order.total_price));
        const params = reminderParams({ nome: order.customer_name || contact?.name || null, produto: order.product_name, valor: formatBRL(order.total_price), link });
        const text = fillTemplate(bodyFor(ctx.tpl, ctx.settings.companyName), params);
        const open = contact ? await windowOpen(contact.id, ctx.official.id, now) : false;
        if (!open && ctx.tpl.state === 'desconhecido') {
            await db().from('payment_reminders').update({ status: 'pendente', sent_at: null, detail: 'Não consegui falar com a Meta; tento de novo em alguns minutos.' }).eq('id', n.id);
            res.waiting++;
            continue;
        }

        if (res.sent > 0) await new Promise(r => setTimeout(r, pauseMs()));
        const out = await deliver({
            official: ctx.official,
            provider: providerFor(ctx.official),
            tpl: ctx.tpl,
            templateName: REMINDER_TEMPLATE,
            jid: waId || toWhatsAppJid(phone),
            params,
            text,
            open,
        });
        if (!out.ok) {
            await finish(n.id, 'falhou', `Não saiu: ${out.error}`.slice(0, 200));
            res.failed++;
            continue;
        }

        try {
            if (!contact) {
                // Comprou sem nunca ter conversado: abre a conversa com o endereço certo que a Meta devolveu.
                const wa = out.waId || toWhatsAppJid(phone).split('@')[0];
                const created = await ContactService.upsert(n.user_id, ctx.official.id, `${wa}@s.whatsapp.net`, wa, order.customer_name);
                if (created?.id) {
                    contact = created as ContactRow;
                    // Já passou da abertura: não começa funil e fica como "proposta enviada" no CRM.
                    await db().from('contacts').update({ ai_tag: 'PROPOSTA_ENVIADA', funnel_status: 'FINALIZADO' }).eq('id', created.id).is('ai_tag', null);
                }
            }
            if (contact) {
                if (!order.contact_id) await db().from('orders').update({ contact_id: contact.id }).eq('id', order.id).eq('user_id', n.user_id).is('contact_id', null);
                await recordInChat(n.user_id, ctx.official.id, contact.id, text, out.messageId, { source: 'pix_reminder', via: out.via });
            }
        } catch (err) {
            console.error('[PIX_LEMBRETE] Mensagem enviada, mas não foi gravada na conversa:', err instanceof Error ? err.message : err);
        }

        await finish(n.id, 'enviado', VIA_DETAIL[out.via], { sent_at: new Date().toISOString(), contact_id: contact?.id || null });
        res.sent++;
        if (out.via === 'gratis') res.free++;
        else res.paid++;
        console.log(`[PIX_LEMBRETE] Lembrete enviado (pedido ${order.id}) | ${out.via === 'gratis' ? 'grátis' : 'modelo pago'}.`);
    }

    // Histórico: não fica para sempre.
    await db().from('payment_reminders').delete().neq('status', 'pendente').lt('created_at', new Date(now.getTime() - 120 * 86_400_000).toISOString());
    return res;
}

const VIA_DETAIL: Record<Via, string> = {
    gratis: 'Mensagem comum: a cliente falou com você nas últimas 24 horas.',
    modelo: 'Pelo modelo da Meta (pago).',
};

/* ─── Tela ──────────────────────────────────────────────────────────────── */

const lastTest = new Map<string, number>();

/** "Testar no meu número": manda o lembrete, com dados de exemplo, para o WhatsApp de avisos do dono. */
export async function sendTestReminder(userId: string): Promise<{ ok: boolean; via?: Via; error?: string }> {
    const last = lastTest.get(userId) || 0;
    if (Date.now() - last < 10_000) return { ok: false, error: 'Espere alguns segundos antes de testar de novo.' };
    const { data: profile } = await db().from('profiles').select('notification_whatsapp').eq('id', userId).maybeSingle();
    if (!profile?.notification_whatsapp) return { ok: false, error: 'Cadastre o seu WhatsApp de avisos em Configurações primeiro.' };
    const official = await officialNumber(userId);
    if (!official) return { ok: false, error: 'Conecte o número oficial (API da Meta) primeiro.' };
    if (official.status !== 'connected') return { ok: false, error: 'O número oficial está desconectado.' };

    lastTest.set(userId, Date.now());
    const settings = await getReminderSettings(userId);
    const tpl = await reminderTemplate(official);
    const params = reminderParams({ nome: 'Maria', produto: 'Produto de exemplo', valor: 'R$ 97,00', link: REMINDER_EXAMPLE[3] });
    const out = await deliver({
        official,
        provider: providerFor(official),
        tpl,
        templateName: REMINDER_TEMPLATE,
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

export interface RecentReminder {
    status: string;
    detail: string | null;
    scheduled_for: string;
    sent_at: string | null;
    cliente: string;
    produto: string | null;
}

export interface ReminderOverview {
    /** false = o banco ainda não tem as tabelas (migração não aplicada). */
    tableReady: boolean;
    settings: ReminderSettings;
    hasPaymentLink: boolean;
    ownerPhoneSet: boolean;
    official: { name: string; connected: boolean } | null;
    template: TemplateInfo & { preview: string };
    recent: RecentReminder[];
}

export async function reminderOverview(userId: string): Promise<ReminderOverview> {
    const [row, hook, profile, official, recent] = await Promise.all([
        db().from('payment_reminder_settings').select('*').eq('user_id', userId).maybeSingle(),
        db().from('payment_webhooks').select('user_id').eq('user_id', userId).maybeSingle(),
        db().from('profiles').select('notification_whatsapp').eq('id', userId).maybeSingle(),
        officialNumber(userId),
        db().from('payment_reminders').select('status, detail, scheduled_for, sent_at, orders(customer_name, product_name)')
            .eq('user_id', userId).order('created_at', { ascending: false }).limit(20),
    ]);
    const settings = reminderSettingsFromRow(row.data as Record<string, unknown> | null);
    const tpl = await reminderTemplate(official);
    return {
        tableReady: !row.error,
        settings,
        hasPaymentLink: !!hook.data,
        ownerPhoneSet: !!profile.data?.notification_whatsapp,
        official: official ? { name: official.name, connected: official.status === 'connected' } : null,
        template: { ...tpl, preview: fillTemplate(bodyFor(tpl, settings.companyName), REMINDER_EXAMPLE) },
        recent: ((recent.data || []) as unknown as (Omit<RecentReminder, 'cliente' | 'produto'> & { orders: { customer_name: string | null; product_name: string | null } | null })[])
            .map(({ orders, ...r }) => ({ ...r, cliente: String(orders?.customer_name || '').trim().split(/\s+/)[0] || 'Cliente', produto: orders?.product_name || null })),
    };
}
