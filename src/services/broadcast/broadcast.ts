/**
 * Disparo para clientes, pelo número oficial (API da Meta):
 * mensagens (modelos), quem recebe, criação, envio em fila e relatório.
 * - Só para quem já mandou mensagem para a loja; nunca para quem pediu para sair.
 * - Mensagem de propaganda aprovada pela Meta.
 * - Das 8h às 21h, no máximo 200 por dia e 1 por pessoa a cada 7 dias.
 * É separado do disparo do painel Admin (tabelas blast_*).
 */
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { sanitizeStages, type CrmStage } from '@/lib/crm-stages';
import { GuardService } from '@/services/whatsapp/guard';
import { toWhatsAppJid } from '@/services/whatsapp/rules';
import { doNotContactPhones } from '@/services/lgpd/do-not-contact';
import { officialNumber, providerFor, recordInChat, stateOf, type OfficialNumber, type TemplateState } from '@/services/delivery/notices';
import { isSendHour } from '@/services/delivery/notice-text';
import { blockKey, recipientJid, selectAudience, type AudienceRow } from './broadcast-audience';
import {
    BROADCAST_FOOTER, BROADCAST_LANGUAGE, DAILY_CAP, PRICE_PER_MESSAGE, REPEAT_DAYS,
    fillBroadcast, footerOf, hasNameVar, metaErrorAction, nameParam, newTemplateName,
    templateProblem, textProblem, toMetaBody,
    type Audience,
} from './broadcast-text';

const db = () => getSupabaseAdmin();

const DAY = 86_400_000;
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
export async function createBroadcastTemplate(userId: string, text: string): Promise<{ ok: true; name: string } | { ok: false; error: string }> {
    const problem = textProblem(text);
    if (problem) return { ok: false, error: problem };
    const provider = providerFor(await officialNumber(userId));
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

async function audienceRows(userId: string): Promise<AudienceRow[]> {
    const rows: AudienceRow[] = [];
    for (let from = 0; from < 50_000; from += 1000) {
        const { data, error } = await db().rpc('broadcast_audience', { p_user: userId }).order('contact_id').range(from, from + 999);
        if (error) throw new Error(error.message);
        const page = (data || []) as AudienceRow[];
        rows.push(...page);
        if (page.length < 1000) break;
    }
    return rows;
}

export async function computeAudience(userId: string, filter: Audience, now: Date = new Date()) {
    const [rows, stages] = await Promise.all([audienceRows(userId), stagesOf(userId)]);
    const blocked = await doNotContactPhones(db(), userId, rows.map(blockKey), { strict: true });
    return selectAudience(rows, filter, stages, blocked, now);
}

/* ─── Criar, pausar, cancelar ───────────────────────────────────────────── */

export interface NewBroadcast {
    templateName: string;
    templateLanguage: string;
    audience: Audience;
    /** O dono marcou que as pessoas aceitaram receber ofertas. */
    confirmed: boolean;
}

async function hasAccess(userId: string): Promise<boolean> {
    const { data } = await db().from('profiles').select('*').eq('id', userId).maybeSingle();
    return !!data && GuardService.checkAccess(data).hasAccess;
}

export async function createBroadcast(userId: string, input: NewBroadcast, now: Date = new Date()): Promise<{ ok: true; total: number } | { ok: false; error: string }> {
    if (!input.confirmed) return { ok: false, error: 'Marque que essas pessoas aceitaram receber as suas ofertas.' };
    if (!(await hasAccess(userId))) return { ok: false, error: 'A sua assinatura está inativa.' };
    const official = await officialNumber(userId);
    if (!official) return { ok: false, error: 'Conecte o número oficial (API da Meta) primeiro.' };
    if (official.status !== 'connected') return { ok: false, error: 'O número oficial está desconectado.' };

    const templates = await marketingTemplates(official);
    if (!templates) return { ok: false, error: 'Não consegui falar com a Meta agora. Tente de novo em alguns minutos.' };
    const tpl = templates.find(t => t.name === input.templateName && t.language === input.templateLanguage);
    if (!tpl || tpl.state !== 'aprovado') return { ok: false, error: 'Essa mensagem ainda não foi aprovada pela Meta.' };
    if (tpl.problem) return { ok: false, error: tpl.problem };

    const { data: active } = await db().from('broadcasts').select('id').eq('user_id', userId).in('status', ['enviando', 'pausado']).limit(1);
    if (active?.length) return { ok: false, error: 'Já existe um disparo em andamento. Espere terminar ou cancele.' };

    const { ids } = await computeAudience(userId, input.audience, now);
    if (!ids.length) return { ok: false, error: 'Ninguém se encaixa nesse filtro agora.' };

    // Nasce pausado: só começa a sair depois que a lista inteira estiver gravada.
    const { data: created, error } = await db().from('broadcasts').insert({
        user_id: userId, instance_id: official.id, template_name: tpl.name, template_language: tpl.language,
        body: tpl.body, footer: tpl.footer, audience: input.audience, status: 'pausado', detail: 'Montando a lista.', total: ids.length,
    }).select('id').single();
    if (error || !created) {
        if (/duplicate key/i.test(error?.message || '')) return { ok: false, error: 'Já existe um disparo em andamento.' };
        console.error('[DISPARO] Não consegui criar:', error?.message);
        return { ok: false, error: 'Não foi possível criar o disparo.' };
    }
    const id = (created as { id: string }).id;
    for (let i = 0; i < ids.length; i += 500) {
        const { error: e } = await db().from('broadcast_recipients')
            .insert(ids.slice(i, i + 500).map(contact_id => ({ broadcast_id: id, user_id: userId, contact_id })));
        if (e) {
            await db().from('broadcasts').delete().eq('id', id);
            console.error('[DISPARO] Não consegui gravar a lista:', e.message);
            return { ok: false, error: 'Não foi possível criar o disparo.' };
        }
    }
    await db().from('broadcasts').update({ status: 'enviando', detail: null }).eq('id', id);
    console.log(`[DISPARO] Usuário ${userId} criou um disparo para ${ids.length} contato(s).`);
    return { ok: true, total: ids.length };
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
        await db().from('broadcast_recipients').update({ status: 'pulado', detail: 'Cancelado.' }).eq('broadcast_id', id).eq('status', 'pendente');
    }
    return { ok: true };
}

/* ─── Envio em fila ─────────────────────────────────────────────────────── */

export interface BroadcastRun { sent: number; skipped: number; failed: number; paused: number; note?: string }

interface ActiveBroadcast { id: string; user_id: string; template_name: string; template_language: string }

interface Recipient { id: string; contact_id: string | null }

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

/** Por que este contato não deve receber agora, ou o endereço dele. */
async function checkRecipient(userId: string, item: Recipient, now: Date): Promise<{ contact: ContactRow; jid: string } | { skip: string }> {
    const { data } = item.contact_id
        ? await db().from('contacts').select('id, whatsapp_id, phone, name, push_name, ai_tag').eq('id', item.contact_id).eq('user_id', userId).maybeSingle()
        : { data: null };
    const contact = data as ContactRow | null;
    if (!contact) return { skip: 'O contato foi apagado.' };
    if (contact.ai_tag === 'OPT_OUT' || (await doNotContactPhones(db(), userId, [blockKey(contact)], { strict: true })).size) {
        return { skip: 'Pediu para não receber mensagens.' };
    }
    if (contact.ai_tag === 'HUMANO' || contact.ai_tag === 'ATENCAO') return { skip: 'A conversa está com uma pessoa.' };
    const jid = recipientJid(contact.whatsapp_id, contact.phone);
    if (!jid) return { skip: 'Sem número de WhatsApp.' };
    const { data: recent } = await db().from('broadcast_recipients').select('id')
        .eq('contact_id', contact.id).eq('status', 'enviado')
        .gte('sent_at', new Date(now.getTime() - REPEAT_DAYS * DAY).toISOString()).limit(1);
    if (recent?.length) return { skip: 'Já recebeu um disparo há pouco.' };
    return { contact, jid };
}

async function sendBatch(b: ActiveBroadcast, res: BroadcastRun, now: Date, pauseMs: () => number): Promise<void> {
    const left = await countRecipients(b.id, ['pendente', 'enviando']);
    if (left === 0) {
        await db().from('broadcasts').update({ status: 'concluido', finished_at: new Date().toISOString() }).eq('id', b.id).eq('status', 'enviando');
        return;
    }
    if (!(await hasAccess(b.user_id))) return pause(b.id, 'A assinatura está inativa.', res);
    const official = await officialNumber(b.user_id);
    if (!official) return pause(b.id, 'Sem número oficial (API da Meta) conectado.', res);
    if (official.status !== 'connected') return; // espera reconectar

    const { count: today, error: countError } = await db().from('broadcast_recipients').select('id', { count: 'exact', head: true })
        .eq('user_id', b.user_id).eq('status', 'enviado').gte('sent_at', new Date(now.getTime() - DAY).toISOString()) as unknown as Count;
    if (countError) return;
    const quota = Math.min(PER_RUN, DAILY_CAP - (today || 0), PER_RUN_TOTAL - res.sent);
    if (quota <= 0) return;

    const templates = await marketingTemplates(official);
    if (!templates) return; // Meta fora do ar: tenta na próxima rodada
    const tpl = templates.find(t => t.name === b.template_name && t.language === b.template_language);
    if (!tpl || tpl.state !== 'aprovado' || tpl.problem) return pause(b.id, 'A mensagem não está mais aprovada pela Meta.', res);
    const provider = providerFor(official);
    if (!provider) return pause(b.id, 'Número oficial sem conexão com a Meta.', res);

    const { data: pending } = await db().from('broadcast_recipients').select('id, contact_id')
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
            await setRecipient(item.id, { status: 'pulado', detail: who.skip });
            res.skipped++;
            continue;
        }
        const name = who.contact.name || who.contact.push_name;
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
            await setRecipient(item.id, { status: action === 'skip' ? 'pulado' : 'falhou', detail });
            if (action === 'skip') res.skipped++;
            else res.failed++;
            continue;
        }

        await setRecipient(item.id, { status: 'enviado', sent_at: new Date().toISOString(), message_id: out.message_id || null, detail: null });
        done++;
        res.sent++;
        await recordInChat(b.user_id, official.id, who.contact.id, fillBroadcast(tpl.body, name, tpl.footer), out.message_id, { source: 'broadcast', broadcast_id: b.id });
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
        .update({ status: 'falhou', detail: 'O envio foi interrompido; confira a conversa.' })
        .eq('status', 'enviando').lt('claimed_at', new Date(now.getTime() - 15 * 60_000).toISOString());
    if (staleError) {
        // Banco ainda sem as tabelas (antes da migração): nada a fazer.
        if (/does not exist|schema cache/i.test(staleError.message)) return { ...res, note: 'Disparo para clientes ainda não ativado no banco.' };
        throw new Error(staleError.message);
    }

    const { data, error } = await db().from('broadcasts').select('id, user_id, template_name, template_language')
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
export async function sendBroadcastTest(userId: string, templateName: string, language: string): Promise<{ ok: boolean; error?: string }> {
    if (Date.now() - (lastTest.get(userId) || 0) < 10_000) return { ok: false, error: 'Espere alguns segundos antes de testar de novo.' };
    const { data: profile } = await db().from('profiles').select('notification_whatsapp').eq('id', userId).maybeSingle();
    const phone = (profile as { notification_whatsapp?: string | null } | null)?.notification_whatsapp;
    if (!phone) return { ok: false, error: 'Cadastre o seu WhatsApp de avisos em Configurações primeiro.' };
    const official = await officialNumber(userId);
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
    official: { name: string; connected: boolean } | null;
    ownerPhoneSet: boolean;
    /** null = a Meta não respondeu (ou não há número oficial). */
    templates: BroadcastTemplate[] | null;
    stages: CrmStage[];
    sentToday: number;
    dailyCap: number;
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

export async function broadcastOverview(userId: string): Promise<BroadcastOverview> {
    const [list, profile, official, stages, today] = await Promise.all([
        db().from('broadcasts').select('id, status, detail, body, footer, total, created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(5),
        db().from('profiles').select('notification_whatsapp').eq('id', userId).maybeSingle(),
        officialNumber(userId),
        stagesOf(userId),
        db().from('broadcast_recipients').select('id', { count: 'exact', head: true })
            .eq('user_id', userId).eq('status', 'enviado').gte('sent_at', new Date(Date.now() - DAY).toISOString()),
    ]);
    const rows = (list.data || []) as { id: string; status: string; detail: string | null; body: string; footer: string | null; total: number; created_at: string }[];
    const broadcasts = await Promise.all(rows.map(async b => ({
        id: b.id, status: b.status, detail: b.detail, preview: fillBroadcast(b.body, 'Maria', b.footer),
        total: b.total, createdAt: b.created_at, counts: await countsFor(userId, b.id),
    })));
    return {
        tableReady: !list.error,
        official: official ? { name: official.name, connected: official.status === 'connected' } : null,
        ownerPhoneSet: !!(profile.data as { notification_whatsapp?: string | null } | null)?.notification_whatsapp,
        templates: official ? await marketingTemplates(official) : null,
        stages: stages.filter(s => !s.hidden),
        sentToday: (today as unknown as Count).count || 0,
        dailyCap: DAILY_CAP,
        broadcasts,
    };
}
