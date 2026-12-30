/**
 * Disparo para clientes, pelo número oficial (API da Meta):
 * mensagens (modelos), quem recebe, criação, envio em fila e relatório.
 * - Para quem já mandou mensagem para a loja, ou para uma lista do dono (que confirma que as
 *   pessoas aceitaram). Nunca para quem pediu para sair nem para quem o dono bloqueou.
 * - Mensagem de propaganda aprovada pela Meta.
 * - Das 8h às 21h, no máximo 100 por dia e 1.000 a cada 30 dias, 1 por pessoa a cada 7 dias.
 * É separado do disparo do painel Admin (tabelas blast_*).
 */
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { sanitizeStages, type CrmStage } from '@/lib/crm-stages';
import { GuardService } from '@/services/whatsapp/guard';
import { phoneKey, toWhatsAppJid } from '@/services/whatsapp/rules';
import { doNotContactPhones } from '@/services/lgpd/do-not-contact';
import { officialNumber, officialNumbers, providerFor, recordInChat, stateOf, type OfficialNumber, type TemplateState } from '@/services/delivery/notices';
import { firstName, isSendHour } from '@/services/delivery/notice-text';
import { blockKey, recipientJid, selectAudience, selectFromList, type AudienceRow, type KnownContact, type Target } from './broadcast-audience';
import { blockedKeys, isBlockedByOwner } from './broadcast-blocked';
import { parseList } from './broadcast-list';
import {
    BROADCAST_FOOTER, BROADCAST_LANGUAGE, DAILY_CAP, MAX_AUDIENCE, MONTHLY_CAP, PRICE_PER_MESSAGE, REPEAT_DAYS,
    fillBroadcast, footerOf, hasNameVar, metaErrorAction, nameParam, newTemplateName,
    templateProblem, textProblem, toMetaBody,
    type Audience, type Excluded,
} from './broadcast-text';

const db = () => getSupabaseAdmin();

const DAY = 86_400_000;
const MONTH = 30 * DAY;
const OPEN_ORDER = ['lancar', 'lancado', 'aguardando_pagamento'];
/** Mensagens de cada disparo por rodada (o relógio roda a cada 2 minutos). */
export const PER_RUN = 15;
const PER_RUN_TOTAL = 60;

type Count = { count: number | null; error: { message: string } | null };

/* ─── Mensagens (modelos da Meta) ───────────────────────────────────────── */

export interface BroadcastTemplate {
    name: string;
    language: string;
    state: TemplateState;
    body: string;
    footer: string | null;
    /** Por que não dá para usar aqui, ou null. */
    problem: string | null;
}

/** Modelos de propaganda da conta (aprovados primeiro); null se a Meta não respondeu. */
export async function marketingTemplates(official: OfficialNumber | null): Promise<BroadcastTemplate[] | null> {
    const provider = providerFor(official);
    const list = provider ? await provider.listTemplates() : null;
    if (!list) return null;
    return list
        .filter(t => t.category.toUpperCase() === 'MARKETING')
        .map(t => ({
            name: t.name, language: t.language, state: stateOf(t.status), body: t.body || '',
            footer: footerOf(t.components), problem: templateProblem(t.body, t.components),
        }))
        .sort((a, b) => Number(b.state === 'aprovado') - Number(a.state === 'aprovado') || b.name.localeCompare(a.name));
}

/** "Enviar para a Meta aprovar": cria a mensagem de propaganda com o rodapé "responda SAIR". */
export async function createBroadcastTemplate(userId: string, text: string, instanceId?: string | null): Promise<{ ok: true; name: string } | { ok: false; error: string }> {
    const problem = textProblem(text);
    if (problem) return { ok: false, error: problem };
    const provider = providerFor(await officialNumber(userId, instanceId));
    if (!provider) return { ok: false, error: 'Conecte o número oficial (API da Meta) primeiro.' };
    const { body, hasName } = toMetaBody(text);
    const name = newTemplateName();
    const r = await provider.createTemplate(name, 'MARKETING', BROADCAST_LANGUAGE, [
        { type: 'BODY', text: body, ...(hasName ? { example: { body_text: [['Maria']] } } : {}) },
        { type: 'FOOTER', text: BROADCAST_FOOTER },
    ]);
    console.log(`[DISPARO] Usuário ${userId} pediu aprovação de uma mensagem | ok=${r.success}`);
    return r.success ? { ok: true, name } : { ok: false, error: `A Meta não aceitou: ${r.error || 'sem explicação'}`.slice(0, 400) };
}

/* ─── Quem recebe ───────────────────────────────────────────────────────── */

export async function stagesOf(userId: string): Promise<CrmStage[]> {
    const { data } = await db().from('profiles').select('crm_stages').eq('id', userId).maybeSingle();
    return sanitizeStages((data as { crm_stages?: unknown } | null)?.crm_stages);
}

/** Lê tudo de uma consulta, de 1000 em 1000 (o banco não devolve mais que isso por vez). */
async function allRows<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
    const rows: T[] = [];
    for (let from = 0; from < 50_000; from += 1000) {
        const { data, error } = await page(from, from + 999);
        if (error) throw new Error(error.message);
        const part = (data || []) as T[];
        rows.push(...part);
        if (part.length < 1000) break;
    }
    return rows;
}

const audienceRows = (userId: string) => allRows<AudienceRow>((a, b) => db().rpc('broadcast_audience', { p_user: userId }).order('contact_id').range(a, b));

interface ContactLite extends KnownContact { active_campaign_id: string | null }

async function allContacts(userId: string): Promise<ContactLite[]> {
    const rows = await allRows<Omit<ContactLite, 'contact_id'> & { id: string }>((a, b) => db().from('contacts')
        .select('id, whatsapp_id, phone, ai_tag, active_campaign_id').eq('user_id', userId).order('id').range(a, b));
    return rows.map(({ id, ...c }) => ({ contact_id: id, ...c }));
}

export interface Selection { targets: Target[]; eligible: number; excluded: Excluded }
export type SelectionResult = ({ ok: true } & Selection) | { ok: false; error: string };

async function listAudience(userId: string, text: string, now: Date): Promise<SelectionResult> {
    const { entries, invalid, repeated } = parseList(text);
    if (entries.length > MAX_AUDIENCE) {
        return { ok: false, error: `A lista tem ${entries.length} números. O máximo é ${MAX_AUDIENCE} por vez.` };
    }
    const since = new Date(now.getTime() - REPEAT_DAYS * DAY).toISOString();
    const [contacts, mine, orders, recent] = await Promise.all([
        allContacts(userId),
        blockedKeys(userId),
        allRows<{ contact_id: string | null }>((a, b) => db().from('orders').select('contact_id')
            .eq('user_id', userId).in('status', OPEN_ORDER).order('id').range(a, b)),
        allRows<{ contact_id: string | null }>((a, b) => db().from('broadcast_recipients').select('contact_id')
            .eq('user_id', userId).eq('status', 'enviado').gte('sent_at', since).order('id').range(a, b)),
    ]);
    const optedOut = await doNotContactPhones(db(), userId, entries.map(e => e.phone), { strict: true });
    const known = new Map<string, KnownContact[]>();
    for (const c of contacts) {
        if (c.whatsapp_id?.endsWith('@instagram')) continue;
        const key = phoneKey(blockKey(c));
        if (key) known.set(key, [...(known.get(key) || []), c]);
    }
    const idsOf = (rows: { contact_id: string | null }[]) => new Set(rows.map(r => r.contact_id).filter((x): x is string => !!x));
    const { targets, excluded } = selectFromList(entries, known, { mine, optedOut, openOrders: idsOf(orders), recent: idsOf(recent) });
    return { ok: true, targets, eligible: targets.length, excluded: { ...excluded, invalido: invalid, repetido: repeated } };
}

/** Quem vai receber com este filtro (ou esta lista). Não manda nada. */
export async function computeAudience(userId: string, filter: Audience, now: Date = new Date()): Promise<SelectionResult> {
    if (filter.source === 'lista') return listAudience(userId, filter.list || '', now);
    const [rows, stages, mine, contacts] = await Promise.all([
        audienceRows(userId),
        stagesOf(userId),
        blockedKeys(userId),
        filter.product ? allContacts(userId) : Promise.resolve([] as ContactLite[]),
    ]);
    const product = new Map(contacts.map(c => [c.contact_id, c.active_campaign_id]));
    const withProduct = filter.product ? rows.map(r => ({ ...r, campaign_id: product.get(r.contact_id) || null })) : rows;
    const blocked = await doNotContactPhones(db(), userId, rows.map(blockKey), { strict: true });
    const { ids, eligible, excluded } = selectAudience(withProduct, filter, stages, blocked, now, mine);
    return { ok: true, targets: ids.map(contact_id => ({ contact_id, phone: null, name: null })), eligible, excluded };
}

/* ─── Criar, pausar, cancelar ───────────────────────────────────────────── */

export interface NewBroadcast {
    templateName: string;
    templateLanguage: string;
    audience: Audience;
    /** O dono marcou que as pessoas aceitaram receber ofertas. */
    confirmed: boolean;
    /** Número oficial escolhido; sem ele, o primeiro. */
    instanceId?: string | null;
}

async function hasAccess(userId: string): Promise<boolean> {
    const { data } = await db().from('profiles').select('*').eq('id', userId).maybeSingle();
    return !!data && GuardService.checkAccess(data).hasAccess;
}

export async function createBroadcast(userId: string, input: NewBroadcast, now: Date = new Date()): Promise<{ ok: true; total: number } | { ok: false; error: string }> {
    if (!input.confirmed) return { ok: false, error: 'Marque que essas pessoas aceitaram receber as suas ofertas.' };
    if (!(await hasAccess(userId))) return { ok: false, error: 'A sua assinatura está inativa.' };
    const official = await officialNumber(userId, input.instanceId);
    if (!official) return { ok: false, error: 'Conecte o número oficial (API da Meta) primeiro.' };
    if (official.status !== 'connected') return { ok: false, error: 'O número oficial está desconectado.' };

    const templates = await marketingTemplates(official);
    if (!templates) return { ok: false, error: 'Não consegui falar com a Meta agora. Tente de novo em alguns minutos.' };
    const tpl = templates.find(t => t.name === input.templateName && t.language === input.templateLanguage);
    if (!tpl || tpl.state !== 'aprovado') return { ok: false, error: 'Essa mensagem ainda não foi aprovada pela Meta.' };
    if (tpl.problem) return { ok: false, error: tpl.problem };

    const { data: active } = await db().from('broadcasts').select('id').eq('user_id', userId).in('status', ['enviando', 'pausado']).limit(1);
    if (active?.length) return { ok: false, error: 'Já existe um disparo em andamento. Espere terminar ou cancele.' };

    const selection = await computeAudience(userId, input.audience, now);
    if (!selection.ok) return selection;
    const { targets } = selection;
    if (!targets.length) return { ok: false, error: input.audience.source === 'lista' ? 'Nenhum número da lista pode receber agora.' : 'Ninguém se encaixa nesse filtro agora.' };
    // Guarda o filtro usado, nunca os números da lista.
    const filter: Audience = { ...input.audience };
    delete filter.list;

    // Nasce pausado: só começa a sair depois que a lista inteira estiver gravada.
    const { data: created, error } = await db().from('broadcasts').insert({
        user_id: userId, instance_id: official.id, template_name: tpl.name, template_language: tpl.language,
        body: tpl.body, footer: tpl.footer, audience: filter, status: 'pausado', detail: 'Montando a lista.', total: targets.length,
    }).select('id').single();
    if (error || !created) {
        if (/duplicate key/i.test(error?.message || '')) return { ok: false, error: 'Já existe um disparo em andamento.' };
        console.error('[DISPARO] Não consegui criar:', error?.message);
        return { ok: false, error: 'Não foi possível criar o disparo.' };
    }
    const id = (created as { id: string }).id;
    for (let i = 0; i < targets.length; i += 500) {
        const { error: e } = await db().from('broadcast_recipients')
            .insert(targets.slice(i, i + 500).map(t => ({ broadcast_id: id, user_id: userId, ...t })));
        if (e) {
            await db().from('broadcasts').delete().eq('id', id);
            console.error('[DISPARO] Não consegui gravar a lista:', e.message);
            return { ok: false, error: 'Não foi possível criar o disparo.' };
        }
    }
    await db().from('broadcasts').update({ status: 'enviando', detail: null }).eq('id', id);
    console.log(`[DISPARO] Usuário ${userId} criou um disparo para ${targets.length} contato(s).`);
    return { ok: true, total: targets.length };
}

export type BroadcastAction = 'pausar' | 'retomar' | 'cancelar';

export async function changeBroadcast(userId: string, id: string, action: BroadcastAction, now: Date = new Date()): Promise<{ ok: boolean; error?: string }> {
    const from = action === 'pausar' ? ['enviando'] : action === 'retomar' ? ['pausado'] : ['enviando', 'pausado'];
    const patch = action === 'pausar' ? { status: 'pausado', detail: 'Você pausou.' }
        : action === 'retomar' ? { status: 'enviando', detail: null }
            : { status: 'cancelado', detail: null, finished_at: now.toISOString() };
    const { data, error } = await db().from('broadcasts').update(patch).eq('id', id).eq('user_id', userId).in('status', from).select('id');
    if (error) return { ok: false, error: 'Não foi possível alterar.' };
    if (!data?.length) return { ok: false, error: 'Esse disparo não pode mais ser alterado.' };
    if (action === 'cancelar') {
        await db().from('broadcast_recipients').update({ status: 'pulado', detail: 'Cancelado.', phone: null, name: null }).eq('broadcast_id', id).eq('status', 'pendente');
    }
    return { ok: true };
}

/* ─── Envio em fila ─────────────────────────────────────────────────────── */

export interface BroadcastRun { sent: number; skipped: number; failed: number; paused: number; note?: string }

interface ActiveBroadcast { id: string; user_id: string; instance_id: string | null; template_name: string; template_language: string }

/** `phone` e `name` só vêm preenchidos para número da lista que ainda não é contato. */
interface Recipient { id: string; contact_id: string | null; phone?: string | null; name?: string | null }

interface ContactRow { id: string; whatsapp_id: string | null; phone: string | null; name: string | null; push_name: string | null; ai_tag: string | null }

async function countRecipients(broadcastId: string, statuses: string[]): Promise<number | null> {
    const { count, error } = await db().from('broadcast_recipients').select('id', { count: 'exact', head: true })
        .eq('broadcast_id', broadcastId).in('status', statuses) as unknown as Count;
    return error ? null : count || 0;
}

async function pause(id: string, detail: string, res: BroadcastRun): Promise<void> {
    await db().from('broadcasts').update({ status: 'pausado', detail }).eq('id', id).eq('status', 'enviando');
    res.paused++;
    console.warn(`[DISPARO] Disparo ${id} pausado: ${detail}`);
}

const setRecipient = async (id: string, patch: Record<string, unknown>) => {
    await db().from('broadcast_recipients').update(patch).eq('id', id);
};

const CONTACT_COLUMNS = 'id, whatsapp_id, phone, name, push_name, ai_tag';

/** Contato com este número (com ou sem o 9), ou null. */
async function contactByPhone(userId: string, phone: string): Promise<ContactRow | null> {
    const key = phoneKey(phone);
    if (!key) return null;
    const variants = key.startsWith('55') && key.length === 12 ? [key, `${key.slice(0, 4)}9${key.slice(4)}`] : [key];
    const { data, error } = await db().from('contacts').select(CONTACT_COLUMNS)
        .eq('user_id', userId).in('whatsapp_id', variants.map(v => `${v}@s.whatsapp.net`)).limit(1);
    if (error) throw new Error(error.message);
    return ((data || []) as ContactRow[])[0] || null;
}

/** Número da lista que recebeu: vira contato, para a conversa e a resposta aparecerem no CRM. */
async function createContact(userId: string, instanceId: string, jid: string, name: string | null): Promise<string | null> {
    const digits = jid.split('@')[0];
    const { data, error } = await db().from('contacts').insert({
        user_id: userId, instance_id: instanceId, whatsapp_id: jid, phone: digits, name: name || digits,
        status: 'active', last_message_at: new Date().toISOString(), followup_stage: 0,
    }).select('id').maybeSingle();
    if (error) {
        // Ela pode ter escrito nesse meio tempo: usa o cadastro que já existe.
        const found = await contactByPhone(userId, digits);
        if (!found) console.error('[DISPARO] Enviado, mas não virou contato:', error.message);
        return found?.id || null;
    }
    return (data as { id: string } | null)?.id || null;
}

/** Por que não deve receber agora, ou o endereço. `contact` null = número da lista que ainda não é contato. */
async function checkRecipient(userId: string, item: Recipient, now: Date): Promise<{ contact: ContactRow | null; jid: string } | { skip: string }> {
    let contact: ContactRow | null = null;
    if (item.contact_id) {
        const { data } = await db().from('contacts').select(CONTACT_COLUMNS).eq('id', item.contact_id).eq('user_id', userId).maybeSingle();
        contact = data as ContactRow | null;
        if (!contact) return { skip: 'O contato foi apagado.' };
    } else if (item.phone) {
        contact = await contactByPhone(userId, item.phone);
    } else {
        return { skip: 'O contato foi apagado.' };
    }

    const number = contact ? blockKey(contact) : item.phone as string;
    if (await isBlockedByOwner(userId, number)) return { skip: 'Você bloqueou este número.' };
    if (contact?.ai_tag === 'OPT_OUT' || (await doNotContactPhones(db(), userId, [number], { strict: true })).size) {
        return { skip: 'Pediu para não receber mensagens.' };
    }
    if (contact?.ai_tag === 'HUMANO' || contact?.ai_tag === 'ATENCAO') return { skip: 'A conversa está com uma pessoa.' };
    const jid = contact ? recipientJid(contact.whatsapp_id, contact.phone) : toWhatsAppJid(number);
    if (!jid) return { skip: 'Sem número de WhatsApp.' };
    if (contact) {
        const { data: recent } = await db().from('broadcast_recipients').select('id')
            .eq('contact_id', contact.id).eq('status', 'enviado')
            .gte('sent_at', new Date(now.getTime() - REPEAT_DAYS * DAY).toISOString()).limit(1);
        if (recent?.length) return { skip: 'Já recebeu um disparo há pouco.' };
    }
    return { contact, jid };
}

/** Quantas mensagens da conta saíram desde então; null se não deu para contar. */
async function sentSince(userId: string, since: Date): Promise<number | null> {
    const { count, error } = await db().from('broadcast_recipients').select('id', { count: 'exact', head: true })
        .eq('user_id', userId).eq('status', 'enviado').gte('sent_at', since.toISOString()) as unknown as Count;
    return error ? null : count || 0;
}

async function sendBatch(b: ActiveBroadcast, res: BroadcastRun, now: Date, pauseMs: () => number): Promise<void> {
    const left = await countRecipients(b.id, ['pendente', 'enviando']);
    if (left === 0) {
        await db().from('broadcasts').update({ status: 'concluido', finished_at: new Date().toISOString() }).eq('id', b.id).eq('status', 'enviando');
        return;
    }
    if (!(await hasAccess(b.user_id))) return pause(b.id, 'A assinatura está inativa.', res);
    if (!b.instance_id) return pause(b.id, 'O número deste disparo foi removido.', res);
    const official = await officialNumber(b.user_id, b.instance_id);
    if (!official) return pause(b.id, 'Sem número oficial (API da Meta) conectado.', res);
    if (official.status !== 'connected') return; // espera reconectar

    const today = await sentSince(b.user_id, new Date(now.getTime() - DAY));
    const month = await sentSince(b.user_id, new Date(now.getTime() - MONTH));
    if (today === null || month === null) return;
    const quota = Math.min(PER_RUN, DAILY_CAP - today, MONTHLY_CAP - month, PER_RUN_TOTAL - res.sent);
    if (quota <= 0) return;

    const templates = await marketingTemplates(official);
    if (!templates) return; // Meta fora do ar: tenta na próxima rodada
    const tpl = templates.find(t => t.name === b.template_name && t.language === b.template_language);
    if (!tpl || tpl.state !== 'aprovado' || tpl.problem) return pause(b.id, 'A mensagem não está mais aprovada pela Meta.', res);
    const provider = providerFor(official);
    if (!provider) return pause(b.id, 'Número oficial sem conexão com a Meta.', res);

    const { data: pending } = await db().from('broadcast_recipients').select('id, contact_id, phone, name')
        .eq('broadcast_id', b.id).eq('status', 'pendente').order('created_at').limit(quota * 2);

    let done = 0;
    let tried = 0;
    for (const item of (pending || []) as Recipient[]) {
        if (done >= quota) break;
        // Pega para esta rodada; se outra já pegou, pula.
        const { data: claimed } = await db().from('broadcast_recipients')
            .update({ status: 'enviando', claimed_at: now.toISOString() }).eq('id', item.id).eq('status', 'pendente').select('id');
        if (!claimed?.length) continue;

        let who: Awaited<ReturnType<typeof checkRecipient>>;
        try {
            who = await checkRecipient(b.user_id, item, now);
        } catch (err) {
            // Não deu para conferir (ex.: lista "Não contatar"): devolve para a fila sem mandar.
            await setRecipient(item.id, { status: 'pendente', claimed_at: null });
            throw err;
        }
        if ('skip' in who) {
            await setRecipient(item.id, { status: 'pulado', detail: who.skip, phone: null, name: null });
            res.skipped++;
            continue;
        }
        const name = [item.name, who.contact?.name, who.contact?.push_name].find(n => firstName(n)) || null;
        // Intervalo entre um envio e outro, mesmo quando o anterior falhou.
        if (tried++ > 0) await new Promise(r => setTimeout(r, pauseMs()));
        const out = await provider.sendTemplate(who.jid, tpl.name, tpl.language,
            hasNameVar(tpl.body) ? [{ type: 'body', parameters: [{ type: 'text', text: nameParam(name) }] }] : []);

        if (!out.success) {
            const { action, detail } = metaErrorAction(out.code, out.error);
            if (action === 'retry' || action === 'pause') {
                await setRecipient(item.id, { status: 'pendente', claimed_at: null, detail });
                if (action === 'pause') await pause(b.id, detail, res);
                return;
            }
            await setRecipient(item.id, { status: action === 'skip' ? 'pulado' : 'falhou', detail, phone: null, name: null });
            if (action === 'skip') res.skipped++;
            else res.failed++;
            continue;
        }

        await setRecipient(item.id, { status: 'enviado', sent_at: new Date().toISOString(), message_id: out.message_id || null, detail: null, phone: null, name: null });
        done++;
        res.sent++;
        // O endereço que a Meta devolve é o mesmo que vem quando a pessoa responder.
        const contactId = who.contact?.id
            || await createContact(b.user_id, official.id, out.wa_id ? `${out.wa_id}@s.whatsapp.net` : who.jid, item.name || null).catch(() => null);
        if (contactId && contactId !== item.contact_id) await setRecipient(item.id, { contact_id: contactId });
        if (contactId) await recordInChat(b.user_id, official.id, contactId, fillBroadcast(tpl.body, name, tpl.footer), out.message_id, { source: 'broadcast', broadcast_id: b.id });
        // Aparece nos custos da Central Meta (só o fim do número, por privacidade).
        const { error: logError } = await db().from('meta_message_logs').insert({
            user_id: b.user_id, template_name: tpl.name, category: 'marketing', recipient_phone: `•••• ${who.jid.split('@')[0].slice(-4)}`,
            message_id: out.message_id || null, status: 'sent', cost_estimated: PRICE_PER_MESSAGE,
        });
        if (logError) console.error('[DISPARO] Enviado, mas não entrou nos custos:', logError.message);
    }

    // Muita falha: para e avisa, para não piorar a nota do número na Meta.
    const failed = await countRecipients(b.id, ['falhou']);
    const sent = await countRecipients(b.id, ['enviado']);
    if (failed !== null && sent !== null && failed >= 5 && failed / (failed + sent) > 0.3) {
        return pause(b.id, 'Muitas mensagens falharam. Confira a conta na Meta antes de continuar.', res);
    }
    if (await countRecipients(b.id, ['pendente', 'enviando']) === 0) {
        await db().from('broadcasts').update({ status: 'concluido', finished_at: new Date().toISOString() }).eq('id', b.id).eq('status', 'enviando');
    }
}

/** Relógio (a cada 2 minutos): manda o próximo lote de cada disparo em andamento. */
export async function processDueBroadcasts(opts: { now?: Date; pauseMs?: () => number } = {}): Promise<BroadcastRun> {
    const now = opts.now || new Date();
    const pauseMs = opts.pauseMs || (() => 1500 + Math.floor(Math.random() * 1500));
    const res: BroadcastRun = { sent: 0, skipped: 0, failed: 0, paused: 0 };
    if (!isSendHour(now)) return { ...res, note: 'Fora do horário (só das 8h às 21h).' };

    // Envio que parou no meio (o servidor reiniciou): não repete, para não mandar duas vezes.
    const { error: staleError } = await db().from('broadcast_recipients')
        .update({ status: 'falhou', detail: 'O envio foi interrompido; confira a conversa.', phone: null, name: null })
        .eq('status', 'enviando').lt('claimed_at', new Date(now.getTime() - 15 * 60_000).toISOString());
    if (staleError) {
        // Banco ainda sem as tabelas (antes da migração): nada a fazer.
        if (/does not exist|schema cache/i.test(staleError.message)) return { ...res, note: 'Disparo para clientes ainda não ativado no banco.' };
        throw new Error(staleError.message);
    }

    const { data, error } = await db().from('broadcasts').select('id, user_id, instance_id, template_name, template_language')
        .eq('status', 'enviando').order('created_at').limit(50);
    if (error) throw new Error(error.message);

    for (const b of (data || []) as ActiveBroadcast[]) {
        if (res.sent >= PER_RUN_TOTAL) break;
        try {
            await sendBatch(b, res, now, pauseMs);
        } catch (err) {
            console.error(`[DISPARO] Falha no disparo ${b.id}:`, err instanceof Error ? err.message : err);
        }
    }

    // Histórico: apaga disparos encerrados há mais de 6 meses.
    await db().from('broadcasts').delete().in('status', ['concluido', 'cancelado']).lt('created_at', new Date(now.getTime() - 180 * DAY).toISOString());
    return res;
}

/* ─── Teste ─────────────────────────────────────────────────────────────── */

const lastTest = new Map<string, number>();

/** "Testar no meu número": manda a mensagem aprovada para o WhatsApp de avisos do dono. */
export async function sendBroadcastTest(userId: string, templateName: string, language: string, instanceId?: string | null): Promise<{ ok: boolean; error?: string }> {
    if (Date.now() - (lastTest.get(userId) || 0) < 10_000) return { ok: false, error: 'Espere alguns segundos antes de testar de novo.' };
    const { data: profile } = await db().from('profiles').select('notification_whatsapp').eq('id', userId).maybeSingle();
    const phone = (profile as { notification_whatsapp?: string | null } | null)?.notification_whatsapp;
    if (!phone) return { ok: false, error: 'Cadastre o seu WhatsApp de avisos em Configurações primeiro.' };
    const official = await officialNumber(userId, instanceId);
    const provider = providerFor(official);
    if (!official || !provider) return { ok: false, error: 'Conecte o número oficial (API da Meta) primeiro.' };
    const tpl = (await marketingTemplates(official))?.find(t => t.name === templateName && t.language === language);
    if (!tpl || tpl.state !== 'aprovado') return { ok: false, error: 'Só dá para testar depois que a Meta aprovar a mensagem.' };
    if (tpl.problem) return { ok: false, error: tpl.problem };

    lastTest.set(userId, Date.now());
    const out = await provider.sendTemplate(toWhatsAppJid(phone), tpl.name, tpl.language,
        hasNameVar(tpl.body) ? [{ type: 'body', parameters: [{ type: 'text', text: 'Maria' }] }] : []);
    return out.success ? { ok: true } : { ok: false, error: `O teste não saiu: ${metaErrorAction(out.code, out.error).detail}` };
}

/* ─── Tela ──────────────────────────────────────────────────────────────── */

export interface BroadcastCounts { enviado: number; entregue: number; lido: number; falhou: number; pulado: number; pendente: number }

export interface BroadcastSummary {
    id: string;
    status: string;
    detail: string | null;
    preview: string;
    total: number;
    createdAt: string;
    counts: BroadcastCounts;
}

export interface BroadcastOverview {
    /** false = o banco ainda não tem as tabelas (migração não aplicada). */
    tableReady: boolean;
    official: { id: string; name: string; connected: boolean } | null;
    /** Todos os números oficiais (quando há mais de um, o dono escolhe). */
    officials: { id: string; name: string; connected: boolean }[];
    /** Produtos para filtrar quem recebe (id da campanha). */
    products: { id: string; label: string }[];
    ownerPhoneSet: boolean;
    /** null = a Meta não respondeu (ou não há número oficial). */
    templates: BroadcastTemplate[] | null;
    stages: CrmStage[];
    sentToday: number;
    dailyCap: number;
    sentMonth: number;
    monthlyCap: number;
    broadcasts: BroadcastSummary[];
}

async function countsFor(userId: string, broadcastId: string): Promise<BroadcastCounts> {
    const rows: { status: string; message_id: string | null }[] = [];
    for (let from = 0; from < 2000; from += 1000) {
        const { data } = await db().from('broadcast_recipients').select('status, message_id')
            .eq('broadcast_id', broadcastId).order('id').range(from, from + 999);
        rows.push(...((data || []) as typeof rows));
        if ((data || []).length < 1000) break;
    }
    // O WhatsApp avisa depois se entregou, se leram ou se falhou (grava na conversa).
    const ids = rows.filter(r => r.status === 'enviado' && r.message_id).map(r => r.message_id as string);
    const after = new Map<string, string>();
    for (let i = 0; i < ids.length; i += 100) {
        const { data } = await db().from('messages').select('message_id, status').eq('user_id', userId).in('message_id', ids.slice(i, i + 100));
        for (const m of (data || []) as { message_id: string; status: string | null }[]) after.set(m.message_id, m.status || '');
    }
    const c: BroadcastCounts = { enviado: 0, entregue: 0, lido: 0, falhou: 0, pulado: 0, pendente: 0 };
    for (const r of rows) {
        if (r.status === 'falhou') c.falhou++;
        else if (r.status === 'pulado') c.pulado++;
        else if (r.status === 'pendente' || r.status === 'enviando') c.pendente++;
        else {
            const s = r.message_id ? after.get(r.message_id) : undefined;
            if (s === 'failed') { c.falhou++; continue; }
            c.enviado++;
            if (s === 'delivered' || s === 'read') c.entregue++;
            if (s === 'read') c.lido++;
        }
    }
    return c;
}

/** Produtos da conta, pela campanha que o contato guarda (nome do produto; sem ficha, o da campanha). */
async function productChoices(userId: string): Promise<{ id: string; label: string }[]> {
    const [campaigns, products] = await Promise.all([
        db().from('campaigns').select('id, name').eq('user_id', userId),
        db().from('products').select('name, campaign_id').eq('user_id', userId),
    ]);
    const named = new Map(((products.data || []) as { name: string; campaign_id: string | null }[])
        .filter(p => p.campaign_id).map(p => [p.campaign_id as string, p.name]));
    return ((campaigns.data || []) as { id: string; name: string }[])
        .map(c => ({ id: c.id, label: named.get(c.id) || c.name }))
        .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
}

export async function broadcastOverview(userId: string, instanceId?: string | null): Promise<BroadcastOverview> {
    const officials = await officialNumbers(userId);
    const selected = officials.find(o => o.id === instanceId) || officials[0] || null;
    const [list, profile, official, stages, today, month, products] = await Promise.all([
        db().from('broadcasts').select('id, status, detail, body, footer, total, created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(5),
        db().from('profiles').select('notification_whatsapp').eq('id', userId).maybeSingle(),
        selected ? officialNumber(userId, selected.id) : Promise.resolve(null),
        stagesOf(userId),
        sentSince(userId, new Date(Date.now() - DAY)),
        sentSince(userId, new Date(Date.now() - MONTH)),
        productChoices(userId),
    ]);
    const rows = (list.data || []) as { id: string; status: string; detail: string | null; body: string; footer: string | null; total: number; created_at: string }[];
    const broadcasts = await Promise.all(rows.map(async b => ({
        id: b.id, status: b.status, detail: b.detail, preview: fillBroadcast(b.body, 'Maria', b.footer),
        total: b.total, createdAt: b.created_at, counts: await countsFor(userId, b.id),
    })));
    return {
        tableReady: !list.error,
        official: official ? { id: official.id, name: official.name, connected: official.status === 'connected' } : null,
        officials,
        products,
        ownerPhoneSet: !!(profile.data as { notification_whatsapp?: string | null } | null)?.notification_whatsapp,
        templates: official ? await marketingTemplates(official) : null,
        stages: stages.filter(s => !s.hidden),
        sentToday: today || 0,
        dailyCap: DAILY_CAP,
        sentMonth: month || 0,
        monthlyCap: MONTHLY_CAP,
        broadcasts,
    };
}
