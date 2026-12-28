/**
 * Vigia e Resumo diário (Etapa 1 do "Sócio do COD").
 *
 * De 5 em 5 minutos (cron), para cada conta com alguma chave ligada na tela:
 *  - confere números, envios, clientes sem resposta, pedidos, anúncios e chaves;
 *  - abre e fecha alertas em owner_alerts e avisa o dono (WhatsApp + celular) UMA vez;
 *  - na hora escolhida, manda o resumo de ontem (um por dia).
 *
 * O Vigia só olha e avisa: não pausa anúncio, não liga nem desliga IA, não manda nada
 * para cliente. A única coisa que ele grava fora das tabelas dele é a situação dos números
 * do QR Code (whatsapp_instances.status), a mesma que a tela WhatsApp grava quando abre.
 */
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { evolutionApi } from '@/lib/evolution';
import { MetaProvider, type MetaConfig } from '@/services/whatsapp/MetaProvider';
import { NotificationService, type AlertChannel } from '@/services/whatsapp/notifications';
import { notifyUser } from '@/services/push/push';
import { PAUSE_TAGS } from '@/services/whatsapp/rules';
import { spDay, spDayStartIso } from '@/services/ads/profit';
import { loadAdProfit } from '@/services/ads/report';
import { formatMicros } from '@/services/ai-credits/pricing';
import { supportInstance, type SupportInstance } from '@/services/signup/signup-code';
import { toEvolutionNumber } from '@/services/whatsapp/rules';
import {
    ALL_KINDS, KIND_RULES, adLine, adsWithoutOrders, ago, alertMessage, brl, clip, ddmm, emptyEvaluation, isDue,
    isMetaTokenError, keyOf, mergeEvaluations, parseMetaHealth, planAlerts, pushSummary, recoveryMessage,
    sendFailure, spHour, summaryMessage, summaryPush, waitingClients,
    type AdWithoutOrder, type AlertKind, type ChatMessage, type Evaluation, type OpenAlert, type Problem,
    type SummaryData, type WaitingClient,
} from './rules';

/** Pedidos que não são venda: cancelado e Pix/boleto ainda não pago (venda por link). */
const NOT_SALE = '(cancelado,aguardando_pagamento)';
const db = () => getSupabaseAdmin();
const CHUNK = 200;
const iso = (ms: number) => new Date(ms).toISOString();
const errMsg = (err: unknown) => (err instanceof Error ? err.message : String(err));

/* ─── Configuração da tela ──────────────────────────────────────────────────── */

export interface WatchSettings {
    vigia_on: boolean;
    summary_on: boolean;
    summary_hour: number;
    ad_alert_on: boolean;
    ad_spend_limit: number;
    ad_conversation_limit: number;
    /** A IA avisa o dono quando não sabe responder (começa LIGADO). */
    ask_owner_on: boolean;
    /** Sócio no WhatsApp: o dono conversa com o número da própria IA (começa DESLIGADO). */
    socio_on: boolean;
    last_summary_day: string | null;
    last_run_at: string | null;
}

/** Tudo começa desligado (o dono liga na tela), menos o aviso de quando a IA não sabe responder. */
export const DEFAULT_WATCH: WatchSettings = {
    vigia_on: false, summary_on: false, summary_hour: 8, ad_alert_on: false,
    ad_spend_limit: 20, ad_conversation_limit: 15, ask_owner_on: true, socio_on: false, last_summary_day: null, last_run_at: null,
};

const SETTINGS_COLS = 'user_id, vigia_on, summary_on, summary_hour, ad_alert_on, ad_spend_limit, ad_conversation_limit, ask_owner_on, socio_on, last_summary_day, last_run_at';

export function normalizeSettings(row: Partial<Record<keyof WatchSettings, unknown>> | null | undefined): WatchSettings {
    if (!row) return { ...DEFAULT_WATCH };
    const num = (v: unknown, d: number) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? d : Number(v));
    return {
        vigia_on: row.vigia_on === true,
        summary_on: row.summary_on === true,
        summary_hour: num(row.summary_hour, 8),
        ad_alert_on: row.ad_alert_on === true,
        ad_spend_limit: num(row.ad_spend_limit, 20),
        ad_conversation_limit: num(row.ad_conversation_limit, 15),
        ask_owner_on: row.ask_owner_on !== false,
        socio_on: row.socio_on === true,
        last_summary_day: typeof row.last_summary_day === 'string' ? row.last_summary_day : null,
        last_run_at: typeof row.last_run_at === 'string' ? row.last_run_at : null,
    };
}

/** A tabela ainda não existe (migração não aplicada)? */
export function isMissingTable(err: { code?: string; message?: string } | null | undefined): boolean {
    if (!err) return false;
    return err.code === '42P01' || err.code === 'PGRST205' || /does not exist|could not find the table/i.test(err.message || '');
}

/* ─── Conta e números ───────────────────────────────────────────────────────── */

interface Instance {
    id: string;
    user_id: string;
    instance_name: string;
    display_name: string | null;
    phone_number: string | null;
    provider_type: string | null;
    status: string | null;
    meta_status: string | null;
    meta_config: MetaConfig | null;
    meta_access_token_encrypted: string | null;
}
const INSTANCE_COLS = 'id, user_id, instance_name, display_name, phone_number, provider_type, status, meta_status, meta_config, meta_access_token_encrypted';

type LiveState = 'open' | 'close' | 'connecting' | 'missing' | 'unreachable' | 'unknown';
interface LiveResult { state: LiveState; httpStatus: number }

interface AdsRow { ad_account_ids: string[] | null; last_sync_at: string | null; last_sync_error: string | null }

interface Account {
    userId: string;
    isAdmin: boolean;
    ownerPhone: string | null;
    openaiStatus: string | null;
    settings: WatchSettings;
    instances: Instance[];
    aiActive: Map<string, boolean>;
    open: OpenAlert[];
}

interface RunCtx {
    now: Date;
    live: Map<string, LiveResult>;
    /** Esta rodada confere o número oficial na Meta? (de 30 em 30 min, ou sempre no "Conferir agora") */
    metaRound: boolean;
    /** Conferências da plataforma (só para o administrador), feitas uma vez por rodada. */
    platform: Evaluation | null;
    /** Número de suporte do CodControl (lido uma vez por rodada, só se precisar). */
    support?: Promise<SupportInstance | null>;
}

function isMeta(i: Instance): boolean {
    return i.provider_type === 'META';
}

/** "número oficial "Camila"" / "número do QR Code "teste 01"". */
function numberName(i: Instance): string {
    const name = i.display_name?.trim() || i.phone_number?.trim();
    const kind = isMeta(i) ? 'número oficial' : 'número do QR Code';
    return name ? `${kind} "${name}"` : kind;
}

/** Mesma escolha do atendimento: a configuração do número; senão a geral (sem número). */
function aiActiveMap(configs: { instance_id: string | null; is_active: boolean | null; created_at: string }[], instances: Instance[]): Map<string, boolean> {
    const newest = <T extends { created_at: string }>(list: T[]) => [...list].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];
    const global = newest(configs.filter(c => !c.instance_id));
    const map = new Map<string, boolean>();
    for (const i of instances) {
        const own = newest(configs.filter(c => c.instance_id === i.id));
        map.set(i.id, (own || global)?.is_active === true);
    }
    return map;
}

async function loadAccounts(settingsRows: Record<string, unknown>[]): Promise<Account[]> {
    const ids = settingsRows.map(r => String(r.user_id));
    if (!ids.length) return [];
    const [profiles, instances, configs, open] = await Promise.all([
        db().from('profiles').select('id, is_admin, notification_whatsapp, openai_key_status').in('id', ids),
        // O Instagram (Direct) não é um número de WhatsApp: o Vigia não confere.
        db().from('whatsapp_instances').select(INSTANCE_COLS).in('user_id', ids).neq('provider_type', 'INSTAGRAM'),
        db().from('ai_configurations').select('user_id, instance_id, is_active, created_at').in('user_id', ids),
        db().from('owner_alerts').select('id, user_id, kind, ref, title, first_seen_at, alerted_at').in('user_id', ids).is('resolved_at', null),
    ]);
    return settingsRows.map(row => {
        const userId = String(row.user_id);
        const p = (profiles.data || []).find(x => x.id === userId) as { is_admin?: boolean; notification_whatsapp?: string | null; openai_key_status?: string | null } | undefined;
        const inst = ((instances.data || []) as Instance[]).filter(i => i.user_id === userId);
        const cfg = ((configs.data || []) as { user_id: string; instance_id: string | null; is_active: boolean | null; created_at: string }[]).filter(c => c.user_id === userId);
        return {
            userId,
            isAdmin: p?.is_admin === true,
            ownerPhone: p?.notification_whatsapp?.trim() || null,
            openaiStatus: p?.openai_key_status || null,
            settings: normalizeSettings(row),
            instances: inst,
            aiActive: aiActiveMap(cfg, inst),
            open: ((open.data || []) as (OpenAlert & { user_id: string })[]).filter(a => a.user_id === userId),
        };
    });
}

/* ─── Números do QR Code (Evolution) ────────────────────────────────────────── */

async function checkLive(instances: Instance[]): Promise<Map<string, LiveResult>> {
    const out = new Map<string, LiveResult>();
    await Promise.all(instances.map(async i => {
        const r = await evolutionApi.connectionStateStrict(i.instance_name);
        const state: LiveState = !r.reachable ? 'unreachable'
            : r.state === 'open' || r.state === 'close' || r.state === 'connecting' || r.state === 'missing' ? r.state
                : 'unknown';
        out.set(i.id, { state, httpStatus: r.httpStatus });
    }));
    return out;
}

function numbersEvaluation(acct: Account, ctx: RunCtx): Evaluation {
    const ev = emptyEvaluation();
    const hasMeta = acct.instances.some(i => isMeta(i) && i.meta_status === 'verified');
    for (const i of acct.instances) {
        if (isMeta(i)) continue;
        const r = ctx.live.get(i.id);
        if (!r || r.state === 'unreachable' || r.state === 'unknown') continue;
        ev.evaluated.add(keyOf('numero_desconectado', i.id));
        if (r.state === 'open') continue;
        const notes: string[] = [];
        if (r.state === 'missing') notes.push('A conexão não existe mais no servidor do WhatsApp: crie de novo na tela WhatsApp do CodControl.');
        if (acct.aiActive.get(i.id)) notes.push('A IA está ligada nele e não consegue responder.');
        if (acct.isAdmin) notes.push('Os códigos de cadastro de clientes novos saem por ele: ninguém consegue se cadastrar até religar.');
        if (hasMeta) notes.push('Os avisos para você passam a sair pelo número oficial.');
        if (r.state !== 'missing') notes.push('Para religar: abra WhatsApp no CodControl e leia o QR Code com o celular desse número.');
        ev.problems.push({ kind: 'numero_desconectado', ref: i.id, title: `O ${numberName(i)} desconectou`, detail: notes.join(' ') });
    }
    return ev;
}

/* ─── Número oficial (Meta) ─────────────────────────────────────────────────── */

async function checkMeta(acct: Account, ctx: RunCtx): Promise<Evaluation> {
    const ev = emptyEvaluation();
    for (const i of acct.instances) {
        if (!isMeta(i) || i.meta_status !== 'verified' || !i.meta_config || !i.meta_access_token_encrypted) continue;
        const hasOpen = acct.open.some(a => a.ref === i.id && (a.kind === 'meta_chave' || a.kind === 'meta_bloqueado' || a.kind === 'meta_qualidade'));
        if (!ctx.metaRound && !hasOpen) continue;
        let provider: MetaProvider;
        try {
            provider = new MetaProvider(i.meta_config, i.meta_access_token_encrypted);
        } catch {
            continue; // chave guardada ilegível: não dá para conferir
        }
        const base = await provider.readPhoneNumber('display_phone_number,verified_name,quality_rating');
        if (!base.ok) {
            if (isMetaTokenError(base.data?.error)) {
                ev.evaluated.add(keyOf('meta_chave', i.id));
                ev.problems.push({
                    kind: 'meta_chave', ref: i.id,
                    title: `A Meta recusou a chave do ${numberName(i)}`,
                    detail: 'A IA não consegue responder nem mandar avisos por ele. Gere uma chave nova no Gerenciador de Negócios da Meta e salve em API Oficial, no CodControl.',
                });
            }
            continue; // outro erro (rede, limite da Meta): fica para a próxima
        }
        ev.evaluated.add(keyOf('meta_chave', i.id));
        ev.evaluated.add(keyOf('meta_qualidade', i.id));
        if (String(base.data?.quality_rating || '').toUpperCase() === 'RED') {
            ev.problems.push({
                kind: 'meta_qualidade', ref: i.id,
                title: `A qualidade do ${numberName(i)} caiu para vermelho`,
                detail: 'Muita gente bloqueou ou denunciou mensagens. A Meta pode limitar ou bloquear o número. Evite mandar mensagem que a pessoa não pediu.',
            });
        }
        const health = await provider.readPhoneNumber('health_status');
        if (!health.ok) continue;
        const parsed = parseMetaHealth(health.data);
        if (!parsed.state) continue;
        ev.evaluated.add(keyOf('meta_bloqueado', i.id));
        if (parsed.state === 'BLOCKED') {
            ev.problems.push({
                kind: 'meta_bloqueado', ref: i.id,
                title: `A Meta bloqueou o envio pelo ${numberName(i)}`,
                detail: [
                    parsed.reasons.length ? `Motivo (em inglês, como a Meta manda): ${parsed.reasons.join(' | ')}` : '',
                    'Enquanto estiver bloqueado, nenhuma mensagem sai por ele. Veja os detalhes no Gerenciador do WhatsApp da Meta.',
                ].filter(Boolean).join('\n'),
            });
        }
    }
    return ev;
}

/* ─── Mensagens que não saem ────────────────────────────────────────────────── */

async function checkSends(acct: Account, ctx: RunCtx): Promise<Evaluation> {
    const ev = emptyEvaluation();
    if (!acct.instances.length) return ev;
    const { data, error } = await db().from('messages')
        .select('instance_id, status, error_message, error_code')
        .eq('user_id', acct.userId).eq('from_me', true)
        .gte('created_at', iso(ctx.now.getTime() - 30 * 60_000))
        .limit(3000);
    if (error) return ev;
    const rows = (data || []) as { instance_id: string | null; status: string | null; error_message: string | null; error_code: string | null }[];
    for (const i of acct.instances) {
        ev.evaluated.add(keyOf('envio_falhando', i.id));
        const r = sendFailure(rows.filter(m => m.instance_id === i.id));
        if (!r) continue;
        ev.problems.push({
            kind: 'envio_falhando', ref: i.id,
            title: `Mensagens não estão saindo pelo ${numberName(i)}`,
            detail: `${r.failed} de ${r.total} falharam nos últimos 30 minutos.${r.topError ? ` Erro mais comum: "${r.topError}".` : ''}`,
        });
    }
    return ev;
}

/* ─── Clientes esperando resposta ───────────────────────────────────────────── */

interface WaitingFacts {
    /** IA ligada e não respondeu (problema). */
    aiMissed: (WaitingClient & { name: string })[];
    /** Esperando uma pessoa (IA pausada na conversa ou desligada no número). */
    waitingForYou: number;
}

async function waitingFacts(acct: Account, ctx: RunCtx): Promise<WaitingFacts | null> {
    const { data, error } = await db().from('messages')
        .select('id, contact_id, instance_id, from_me, status, created_at, type, content')
        .eq('user_id', acct.userId)
        .gte('created_at', iso(ctx.now.getTime() - 48 * 3_600_000))
        .order('created_at', { ascending: false })
        .limit(5000);
    if (error) return null;
    const waiting = waitingClients((data || []) as ChatMessage[], ctx.now, { minMinutes: 10, maxHours: 24 });
    if (!waiting.length) return { aiMissed: [], waitingForYou: 0 };

    const ids = [...new Set(waiting.map(w => w.contact_id))];
    const contacts = new Map<string, { name: string | null; push_name: string | null; phone: string | null; ai_tag: string | null }>();
    for (let k = 0; k < ids.length; k += CHUNK) {
        const { data: cs } = await db().from('contacts').select('id, name, push_name, phone, ai_tag').in('id', ids.slice(k, k + CHUNK));
        for (const c of (cs || []) as { id: string; name: string | null; push_name: string | null; phone: string | null; ai_tag: string | null }[]) contacts.set(c.id, c);
    }
    const aiMissed: WaitingFacts['aiMissed'] = [];
    let waitingForYou = 0;
    for (const w of waiting) {
        const c = contacts.get(w.contact_id);
        const tag = c?.ai_tag || null;
        if (tag === 'OPT_OUT') continue;
        const paused = !!tag && (PAUSE_TAGS as readonly string[]).includes(tag);
        const aiOn = !!(w.instance_id && acct.aiActive.get(w.instance_id));
        if (aiOn && !paused) aiMissed.push({ ...w, name: c?.name?.trim() || c?.push_name?.trim() || c?.phone || 'Cliente' });
        else waitingForYou++;
    }
    return { aiMissed, waitingForYou };
}

function waitingEvaluation(w: WaitingFacts, ctx: RunCtx): Evaluation {
    const ev = emptyEvaluation();
    ev.evaluated.add(keyOf('cliente_esperando', '*'));
    for (const c of w.aiMissed) {
        ev.problems.push({
            kind: 'cliente_esperando',
            ref: `${c.contact_id}:${c.first_message_id}`,
            title: `${clip(c.name, 40)} — ${c.snippet} (${ago(c.since, ctx.now)})`,
            detail: '',
        });
    }
    return ev;
}

/* ─── Pedidos e Logzz ───────────────────────────────────────────────────────── */

interface OrderFacts { toLaunchCount: number; toSendCount: number; deliveriesToday: number; ev: Evaluation }

async function orderFacts(acct: Account, ctx: RunCtx): Promise<OrderFacts | null> {
    const now = ctx.now.getTime();
    const today = spDay(ctx.now);
    const [hook, list, toLaunch] = await Promise.all([
        db().from('logzz_webhooks').select('user_id').eq('user_id', acct.userId).maybeSingle(),
        db().from('orders')
            .select('id, status, created_at, customer_name, product_name, total_price, delivery_date, logzz_status_at, sale_type')
            .eq('user_id', acct.userId).in('status', ['lancar', 'lancado'])
            .gte('created_at', iso(now - 30 * 86_400_000)).limit(2000),
        db().from('orders').select('id', { count: 'exact', head: true }).eq('user_id', acct.userId).eq('status', 'lancar'),
    ]);
    if (list.error) return null;
    const orders = (list.data || []) as {
        id: string; status: string; created_at: string; customer_name: string | null; product_name: string | null;
        total_price: number | string | null; delivery_date: string | null; logzz_status_at: string | null; sale_type: string | null;
    }[];
    const ev = emptyEvaluation();
    ev.evaluated.add(keyOf('pedido_para_lancar', '*'));
    ev.evaluated.add(keyOf('entrega_sem_noticia', '*'));
    const usesLogzz = !!hook.data;
    const twoDaysAgo = spDay(new Date(now - 2 * 86_400_000));
    for (const o of orders) {
        const who = `${clip(o.customer_name, 30) || 'Cliente'} — ${clip(o.product_name, 30) || 'pedido'}`;
        const age = now - Date.parse(o.created_at);
        const logzzOrder = usesLogzz && o.sale_type !== 'livre';
        if (logzzOrder && o.status === 'lancar' && age >= 2 * 3_600_000 && age <= 7 * 86_400_000) {
            ev.problems.push({ kind: 'pedido_para_lancar', ref: o.id, title: `${who} — ${brl(Number(o.total_price) || 0)} (${ago(o.created_at, ctx.now)})`, detail: '' });
        }
        if (logzzOrder && o.status === 'lancado') {
            const last = o.logzz_status_at || o.created_at;
            const late = o.delivery_date ? o.delivery_date <= twoDaysAgo : now - Date.parse(last) >= 5 * 86_400_000;
            if (late) {
                const when = o.delivery_date ? `entrega era ${ddmm(o.delivery_date)}` : `sem notícia ${ago(last, ctx.now)}`;
                ev.problems.push({ kind: 'entrega_sem_noticia', ref: o.id, title: `${who} (${when})`, detail: '' });
            }
        }
    }
    // Pedidos "Do meu jeito" não vão para a Logzz: contam como "para enviar".
    const toSendCount = orders.filter(o => o.status === 'lancar' && o.sale_type === 'livre').length;
    return {
        toLaunchCount: (toLaunch.count ?? orders.filter(o => o.status === 'lancar').length) - toSendCount,
        toSendCount,
        deliveriesToday: orders.filter(o => o.status === 'lancado' && o.delivery_date === today).length,
        ev,
    };
}

/* ─── Anúncios e chaves ─────────────────────────────────────────────────────── */

async function loadAds(userId: string): Promise<AdsRow | null> {
    const { data } = await db().from('ad_profit_settings').select('ad_account_ids, last_sync_at, last_sync_error').eq('user_id', userId).maybeSingle();
    return (data as AdsRow | null) || null;
}

function adsConfigured(ads: AdsRow | null): boolean {
    return !!ads?.ad_account_ids?.length;
}

function adsReadEvaluation(ads: AdsRow | null, ctx: RunCtx): Evaluation {
    const ev = emptyEvaluation();
    ev.evaluated.add(keyOf('anuncios_sem_leitura', ''));
    if (!adsConfigured(ads) || !ads) return ev;
    const tail = 'O Lucro por anúncio e o alerta de anúncio ficam parados até resolver. Veja em Lucro por anúncio.';
    if (ads.last_sync_error) {
        ev.problems.push({ kind: 'anuncios_sem_leitura', ref: '', title: 'Não estou conseguindo ler o gasto dos anúncios', detail: `Erro: ${clip(ads.last_sync_error, 200)} ${tail}` });
    } else if (ads.last_sync_at && ctx.now.getTime() - Date.parse(ads.last_sync_at) > 3 * 3_600_000) {
        ev.problems.push({ kind: 'anuncios_sem_leitura', ref: '', title: 'A leitura do gasto dos anúncios parou', detail: `A última leitura foi ${ago(ads.last_sync_at, ctx.now)} (ela roda de hora em hora). ${tail}` });
    }
    return ev;
}

function openaiEvaluation(acct: Account, walletMode: string | null): Evaluation {
    const ev = emptyEvaluation();
    ev.evaluated.add(keyOf('openai_chave', ''));
    const st = acct.openaiStatus;
    const anyAi = [...acct.aiActive.values()].some(Boolean);
    if (!anyAi || (st !== 'insufficient_quota' && st !== 'invalid_key')) return ev;
    ev.problems.push({
        kind: 'openai_chave', ref: '',
        title: st === 'insufficient_quota' ? 'A IA parou: a conta da OpenAI ficou sem saldo' : 'A IA parou: a OpenAI recusou a chave',
        detail: walletMode === 'credits'
            ? 'A chave dos Créditos CodControl deu erro. Fale com o suporte do CodControl.'
            : 'Enquanto isso a IA não responde ninguém. Coloque saldo na conta da OpenAI ou troque a chave em Configurações.',
    });
    return ev;
}

async function adsFacts(acct: Account, ads: AdsRow | null, ctx: RunCtx): Promise<AdWithoutOrder[] | null> {
    if (!adsConfigured(ads)) return [];
    const now = ctx.now.getTime();
    const fromDay = spDay(new Date(now - 29 * 86_400_000));
    const fromIso = spDayStartIso(fromDay);
    const [spend, leads] = await Promise.all([
        db().from('ad_spend_daily').select('ad_id, ad_name, day, spend').eq('user_id', acct.userId).gte('day', fromDay).limit(10000),
        db().from('contacts').select('id, origin_ad, origin_captured_at, created_at')
            .eq('user_id', acct.userId).not('origin_ad', 'is', null).gte('origin_captured_at', fromIso).limit(10000),
    ]);
    if (spend.error || leads.error) return null;
    const leadRows = ((leads.data || []) as { id: string; origin_ad: { sourceId?: unknown } | null; origin_captured_at: string | null; created_at: string }[])
        .map(c => ({ id: c.id, ad_id: c.origin_ad?.sourceId ? String(c.origin_ad.sourceId) : '', at: c.origin_captured_at || c.created_at }))
        .filter(l => l.ad_id);
    const adOf = new Map(leadRows.map(l => [l.id, l.ad_id]));
    const orders: { ad_id: string; order_id: string; at: string }[] = [];
    const ids = leadRows.map(l => l.id);
    for (let k = 0; k < ids.length; k += CHUNK) {
        const { data, error } = await db().from('orders').select('id, contact_id, created_at')
            .eq('user_id', acct.userId).in('contact_id', ids.slice(k, k + CHUNK))
            .not('status', 'in', NOT_SALE).gte('created_at', fromIso);
        if (error) return null;
        for (const o of (data || []) as { id: string; contact_id: string; created_at: string }[]) {
            const ad = adOf.get(o.contact_id);
            if (ad) orders.push({ ad_id: ad, order_id: o.id, at: o.created_at });
        }
    }
    return adsWithoutOrders({
        spend: ((spend.data || []) as { ad_id: string; ad_name: string | null; day: string; spend: number | string }[])
            .map(r => ({ ad_id: String(r.ad_id), ad_name: r.ad_name, day: r.day, spend: Number(r.spend) || 0 })),
        leads: leadRows.map(l => ({ ad_id: l.ad_id, at: l.at })),
        orders,
        limits: { spend: acct.settings.ad_spend_limit, conversations: acct.settings.ad_conversation_limit },
        today: spDay(ctx.now),
        yesterday: spDay(new Date(now - 86_400_000)),
    });
}

function adsEvaluation(list: AdWithoutOrder[]): Evaluation {
    const ev = emptyEvaluation();
    ev.evaluated.add(keyOf('anuncio_sem_pedido', '*'));
    for (const a of list) {
        ev.problems.push({
            kind: 'anuncio_sem_pedido',
            ref: `${a.ad_id}:${a.marker}:${a.level}`,
            title: `${adLine(a)}${a.level === 2 ? ' (já passou do dobro do limite)' : ''}`,
            detail: '',
        });
    }
    return ev;
}

/* ─── Plataforma (só para o administrador) ──────────────────────────────────── */

const when = (isoText: string) => new Date(isoText).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });

async function platformEvaluation(ctx: RunCtx): Promise<Evaluation> {
    const ev = emptyEvaluation();
    const now = ctx.now.getTime();

    // 1) Servidor da Evolution: só conta como fora se TODAS as conferências falharam.
    const results = [...ctx.live.values()].filter(r => r.state !== 'unknown');
    if (results.length) {
        ev.evaluated.add(keyOf('servidor_whatsapp', ''));
        if (results.every(r => r.state === 'unreachable')) {
            const code = results[0].httpStatus;
            const why = code === 401 || code === 403 ? 'recusou a chave de acesso' : code ? `respondeu com erro ${code}` : 'não respondeu';
            ev.problems.push({
                kind: 'servidor_whatsapp', ref: '',
                title: 'O servidor do WhatsApp (Evolution) está fora do ar',
                detail: `Ele ${why}. Os números do QR Code ficam sem enviar e receber, e os códigos de cadastro não saem. Confira o serviço da Evolution no Coolify.`,
            });
        }
    }

    // 2) Fila das mensagens de clientes.
    const [stuck, failed, lastFail] = await Promise.all([
        db().from('webhook_jobs').select('id', { count: 'exact', head: true }).in('status', ['pending', 'processing']).lt('created_at', iso(now - 10 * 60_000)),
        db().from('webhook_jobs').select('id', { count: 'exact', head: true }).eq('status', 'failed').gte('created_at', iso(now - 60 * 60_000)),
        db().from('webhook_jobs').select('last_error').eq('status', 'failed').gte('created_at', iso(now - 60 * 60_000)).order('created_at', { ascending: false }).limit(1).maybeSingle(),
    ]);
    if (!stuck.error && !failed.error) {
        ev.evaluated.add(keyOf('fila_parada', ''));
        const s = stuck.count || 0;
        const f = failed.count || 0;
        if (s > 0 || f > 0) {
            const err = (lastFail.data as { last_error?: string | null } | null)?.last_error;
            ev.problems.push({
                kind: 'fila_parada', ref: '',
                title: 'Mensagens de clientes não estão sendo processadas',
                detail: [
                    s ? `${s} esperando na fila há mais de 10 minutos.` : '',
                    f ? `${f} deram erro na última hora${err ? ` (último erro: "${clip(err, 150)}")` : ''}.` : '',
                    'A IA pode estar sem responder. Veja os registros do CodControl no Coolify.',
                ].filter(Boolean).join(' '),
            });
        }
    }

    // 3) Avisos da Kiwify recusados (senha do aviso não confere).
    const kiw = await db().from('webhook_logs').select('id, status, created_at')
        .eq('provider', 'kiwify').eq('valid_signature', false).gte('created_at', iso(now - 86_400_000)).limit(50);
    if (!kiw.error) {
        ev.evaluated.add(keyOf('kiwify_recusado', '*'));
        for (const k of (kiw.data || []) as { id: string; status: string | null; created_at: string }[]) {
            ev.problems.push({ kind: 'kiwify_recusado', ref: k.id, title: `${when(k.created_at)} — situação "${clip(k.status, 40) || 'sem nome'}"`, detail: '' });
        }
    }

    // 4) Cadastros que começaram e não terminaram.
    const codes = await db().from('activation_codes').select('id, whatsapp, email, created_at')
        .eq('used', false).gte('created_at', iso(now - 86_400_000)).lte('created_at', iso(now - 20 * 60_000)).limit(50);
    if (!codes.error) {
        const rows = (codes.data || []) as { id: string; whatsapp: string | null; email: string | null; created_at: string }[];
        const emails = [...new Set(rows.map(r => (r.email || '').toLowerCase().trim()).filter(Boolean))];
        const done = new Set<string>();
        let known = true;
        if (emails.length) {
            const { data: ps, error } = await db().from('profiles').select('email').in('email', emails);
            if (error) known = false; // não dá para saber quem terminou: fica para a próxima
            for (const p of (ps || []) as { email: string | null }[]) if (p.email) done.add(p.email.toLowerCase().trim());
        }
        if (known) {
            ev.evaluated.add(keyOf('cadastro_parado', '*'));
            for (const r of rows) {
                if (done.has((r.email || '').toLowerCase().trim())) continue;
                ev.problems.push({ kind: 'cadastro_parado', ref: r.id, title: `${r.email || 'sem e-mail'} · WhatsApp ${r.whatsapp || '—'} (${ago(r.created_at, ctx.now)})`, detail: '' });
            }
        }
    }

    // 5) Créditos CodControl: a OpenAI da plataforma recusou a chave ou ficou sem saldo.
    const wallets = await db().from('ai_wallets').select('user_id').eq('mode', 'credits').limit(2000);
    if (!wallets.error) {
        const ids = ((wallets.data || []) as { user_id: string }[]).map(w => w.user_id);
        let bad = 0;
        let ok = true;
        for (let k = 0; k < ids.length; k += CHUNK) {
            const { data, error } = await db().from('profiles').select('id').in('id', ids.slice(k, k + CHUNK)).in('openai_key_status', ['insufficient_quota', 'invalid_key']);
            if (error) { ok = false; break; }
            bad += (data || []).length;
        }
        if (ok) {
            ev.evaluated.add(keyOf('openai_chave', 'creditos'));
            if (bad > 0) {
                ev.problems.push({
                    kind: 'openai_chave', ref: 'creditos',
                    title: `A IA de ${bad === 1 ? '1 cliente' : `${bad} clientes`} dos Créditos CodControl parou`,
                    detail: 'A OpenAI da plataforma recusou a chave ou ficou sem saldo. Confira o saldo e a recarga automática na OpenAI.',
                });
            }
        }
    }
    return ev;
}

/* ─── Envio para o dono ─────────────────────────────────────────────────────── */

/** Número que manda o aviso: um do QR Code que esteja de fato conectado; senão o oficial. */
function pickChannel(instances: Instance[], live: Map<string, LiveResult>): AlertChannel | null {
    const works = (i: Instance) => {
        if (isMeta(i)) return i.meta_status === 'verified' || i.status === 'connected';
        const r = live.get(i.id);
        // Conferido agora: só serve se está aberto (servidor fora não serve). Não conferido: vale o banco.
        return r ? r.state === 'open' : i.status === 'connected';
    };
    const usable = instances.filter(works);
    const pick = usable.find(i => !isMeta(i)) || usable[0];
    return pick ? { id: pick.id, user_id: pick.user_id, instance_name: pick.instance_name, provider_type: pick.provider_type } : null;
}

interface PushText { title: string; body: string; url: string; tag: string }

/**
 * Último recurso: nenhum número da conta conseguiu mandar. O aviso sai pelo número de
 * suporte do CodControl (o mesmo dos códigos de cadastro), como texto normal (grátis).
 */
async function viaSupport(ctx: RunCtx, tried: string | null, ownerPhone: string, text: string, kind: string): Promise<boolean> {
    ctx.support ??= supportInstance(db());
    const support = await ctx.support;
    if (!support || support.instance_name === tried) return false;
    const body = `📢 *Aviso da sua conta no CodControl*\n_(enviado pelo número de suporte do CodControl, porque os seus números não conseguiram mandar)_\n\n${text}`;
    try {
        const res = await evolutionApi.sendTextMessage(support.instance_name, toEvolutionNumber(ownerPhone), body);
        const ok = !!res?.key?.id;
        console.log(ok ? `[VIGIA] ✅ ${kind} enviado pelo número de suporte.` : `[VIGIA] ❌ Número de suporte não confirmou o envio (${kind}).`);
        return ok;
    } catch (err) {
        console.error(`[VIGIA] ❌ Número de suporte falhou (${kind}):`, errMsg(err));
        return false;
    }
}

async function deliverOwner(acct: Account, ctx: RunCtx, text: string, push: PushText, kind: string): Promise<{ whatsapp: boolean; push: number }> {
    let whatsapp = false;
    const channel = pickChannel(acct.instances, ctx.live);
    if (acct.ownerPhone && channel) {
        whatsapp = await NotificationService.sendSaleNotification(channel, text, acct.ownerPhone, kind).catch(() => false);
    }
    if (acct.ownerPhone && !whatsapp) {
        whatsapp = await viaSupport(ctx, channel && channel.provider_type !== 'META' ? channel.instance_name : null, acct.ownerPhone, text, kind);
    }
    const pushed = await notifyUser(acct.userId, 'alert', push).catch(() => 0);
    return { whatsapp, push: pushed };
}

/** Não chegou em lugar nenhum, mas deveria (tem WhatsApp de avisos)? Então tenta de novo na próxima. */
const shouldRetry = (acct: Account, r: { whatsapp: boolean; push: number }) => !!acct.ownerPhone && !r.whatsapp && r.push === 0;

/* ─── Abrir, avisar e fechar alertas ────────────────────────────────────────── */

interface AlertRow extends OpenAlert { detail: string | null; resolved_at: string | null }

async function reconcile(acct: Account, ev: Evaluation, silent: Set<AlertKind>, ctx: RunCtx): Promise<{ sent: number; resolved: number }> {
    const plan = planAlerts(acct.open, ev, silent);
    const nowIso = ctx.now.toISOString();

    const rows: AlertRow[] = [];
    for (const p of plan.present) {
        const { data, error } = await db().rpc('owner_alert_open', {
            p_user: acct.userId, p_kind: p.kind, p_ref: p.ref, p_title: clip(p.title, 300), p_detail: (p.detail || '').slice(0, 1500) || null,
        });
        if (error || !data) {
            console.error(`[VIGIA] Não deu para abrir o alerta ${p.kind}:`, error?.message || 'sem resposta');
            continue;
        }
        rows.push((Array.isArray(data) ? data[0] : data) as AlertRow);
    }

    // Número do QR Code confirmado como desconectado: a situação na tela acompanha o Vigia
    // (antes do aviso, para o aviso já sair pelo número oficial).
    for (const r of rows) {
        if (r.kind !== 'numero_desconectado') continue;
        const confirmed = !!r.alerted_at || isDue({ kind: r.kind, first_seen_at: r.first_seen_at, alerted_at: null }, ctx.now);
        const inst = acct.instances.find(i => i.id === r.ref);
        if (confirmed && inst && inst.status === 'connected') {
            await db().from('whatsapp_instances').update({ status: 'disconnected', updated_at: nowIso }).eq('id', inst.id).eq('status', 'connected');
            inst.status = 'disconnected';
        }
    }

    let sent = 0;
    const dueIds = rows.filter(r => isDue({ kind: r.kind as AlertKind, first_seen_at: r.first_seen_at, alerted_at: r.alerted_at }, ctx.now)).map(r => r.id);
    if (dueIds.length) {
        const { data: claimed } = await db().from('owner_alerts').update({ alerted_at: nowIso })
            .in('id', dueIds).is('alerted_at', null).is('resolved_at', null)
            .select('id, kind, ref, title, detail');
        const list = (claimed || []) as { id: string; kind: AlertKind; ref: string; title: string; detail: string | null }[];
        if (list.length) {
            const problems: Problem[] = list.map(c => ({ kind: c.kind, ref: c.ref, title: c.title, detail: c.detail || '' }));
            const push = pushSummary(problems);
            const res = await deliverOwner(acct, ctx, alertMessage(problems), { ...push, url: '/dashboard', tag: 'vigia' }, 'Vigia');
            if (shouldRetry(acct, res)) {
                await db().from('owner_alerts').update({ alerted_at: null }).in('id', list.map(c => c.id));
                console.error(`[VIGIA] Aviso não chegou (conta ${acct.userId.slice(0, 8)}): tento de novo na próxima rodada.`);
            } else {
                sent = list.length;
                for (const c of list) {
                    const r = rows.find(x => x.id === c.id);
                    if (r) r.alerted_at = nowIso;
                }
            }
        }
    }

    let resolved = 0;
    if (plan.resolve.length) {
        const { data: closed } = await db().from('owner_alerts').update({ resolved_at: nowIso })
            .in('id', plan.resolve.map(r => r.id)).is('resolved_at', null)
            .select('id, title');
        const list = (closed || []) as { id: string; title: string }[];
        resolved = list.length;
        const announce = new Set(plan.resolve.filter(r => r.announce).map(r => r.id));
        const titles = list.filter(c => announce.has(c.id)).map(c => c.title);
        if (titles.length) {
            await deliverOwner(acct, ctx, recoveryMessage(titles), {
                title: '✅ Voltou ao normal',
                body: titles.length > 1 ? `${titles[0]} e mais ${titles.length - 1}` : titles[0],
                url: '/dashboard', tag: 'vigia-ok',
            }, 'Vigia (resolvido)');
        }
    }
    return { sent, resolved };
}

/* ─── Resumo das 8h ─────────────────────────────────────────────────────────── */

interface Facts {
    ads: AdsRow | null;
    waiting: WaitingFacts | null;
    orders: OrderFacts | null;
    adsList: AdWithoutOrder[] | null;
    /** A conta registra vendas no CRM? (venda com entrega fechada pela IA ou lançada à mão) */
    sellsTracked: boolean;
}

/**
 * Quem vende por link (produto digital, comércio) ainda não gera pedido no CRM.
 * Para essas contas o alerta de anúncio e a linha de pedidos ficam de fora (seria aviso falso).
 */
async function hasTrackedSales(userId: string): Promise<boolean> {
    const { count, error } = await db().from('orders').select('id', { count: 'exact', head: true }).eq('user_id', userId).not('status', 'in', NOT_SALE);
    return !error && (count || 0) > 0;
}

async function buildSummary(acct: Account, ctx: RunCtx, facts: Facts): Promise<SummaryData> {
    const uid = acct.userId;
    const today = spDay(ctx.now);
    const day = spDay(new Date(ctx.now.getTime() - 86_400_000));
    const from = spDayStartIso(day);
    const to = spDayStartIso(today);
    const adsOn = adsConfigured(facts.ads);

    const [all, fromAds, orders, spend, events, wallet, open] = await Promise.all([
        db().from('contacts').select('id', { count: 'exact', head: true }).eq('user_id', uid).gte('created_at', from).lt('created_at', to),
        db().from('contacts').select('id', { count: 'exact', head: true }).eq('user_id', uid).not('origin_ad', 'is', null).gte('created_at', from).lt('created_at', to),
        db().from('orders').select('total_price').eq('user_id', uid).not('status', 'in', NOT_SALE).gte('created_at', from).lt('created_at', to).limit(5000),
        adsOn ? db().from('ad_spend_daily').select('spend').eq('user_id', uid).eq('day', day).limit(5000) : Promise.resolve({ data: null, error: null }),
        db().from('logzz_webhook_events').select('matched_order_id, mapped_status').eq('user_id', uid)
            .gte('received_at', from).lt('received_at', to).not('matched_order_id', 'is', null)
            .in('mapped_status', ['entregue', 'frustrado', 'cancelado']).limit(5000),
        db().from('ai_wallets').select('mode, balance_micros').eq('user_id', uid).maybeSingle(),
        db().from('owner_alerts').select('kind, title, alerted_at').eq('user_id', uid).is('resolved_at', null).not('alerted_at', 'is', null),
    ]);

    let profit7d: SummaryData['profit7d'] = null;
    if (adsOn) {
        try {
            const r = await loadAdProfit(uid, '7d');
            profit7d = { profit: r.totals.profit, forecast: r.totals.forecastProfit };
        } catch (err) {
            console.error('[VIGIA] Lucro de 7 dias não saiu no resumo:', errMsg(err));
        }
    }
    const ev = (events.data || []) as { matched_order_id: string; mapped_status: string }[];
    const distinct = (st: string) => new Set(ev.filter(e => e.mapped_status === st).map(e => e.matched_order_id)).size;
    const orderRows = (orders.data || []) as { total_price: number | string | null }[];
    const w = wallet.data as { mode?: string; balance_micros?: number | string } | null;
    const spendRows = (spend.data || []) as { spend: number | string }[];

    return {
        day,
        newContacts: all.count || 0,
        newFromAds: fromAds.count || 0,
        orders: orderRows.length,
        ordersValue: orderRows.reduce((s, o) => s + (Number(o.total_price) || 0), 0),
        spend: adsOn ? Math.round(spendRows.reduce((s, r) => s + (Number(r.spend) || 0), 0) * 100) / 100 : null,
        profit7d,
        delivered: distinct('entregue'),
        frustrated: distinct('frustrado'),
        canceled: distinct('cancelado'),
        deliveriesToday: facts.orders?.deliveriesToday ?? 0,
        toLaunch: facts.orders?.toLaunchCount ?? 0,
        toSend: facts.orders?.toSendCount ?? 0,
        waitingForYou: facts.waiting?.waitingForYou ?? 0,
        aiMissed: facts.waiting?.aiMissed.length ?? 0,
        adsWithoutOrders: facts.adsList ?? [],
        vigiaOn: acct.settings.vigia_on,
        // Só os problemas "de sistema": pedidos, clientes e anúncios já aparecem nas outras partes.
        openProblems: ((open.data || []) as { kind: AlertKind; title: string }[]).filter(a => KIND_RULES[a.kind] && !KIND_RULES[a.kind].list).map(a => a.title),
        credits: w?.mode === 'credits' ? formatMicros(Number(w.balance_micros) || 0).replace(/ /g, ' ') : null,
        hour: spHour(ctx.now),
        tracksOrders: facts.sellsTracked,
    };
}

function summaryDue(s: WatchSettings, now: Date): boolean {
    const h = spHour(now);
    return s.summary_on && h >= s.summary_hour && h < 21 && s.last_summary_day !== spDay(now);
}

async function sendDailySummary(acct: Account, ctx: RunCtx, facts: Facts): Promise<boolean> {
    const today = spDay(ctx.now);
    // Marca o dia ANTES de mandar: duas rodadas juntas não mandam dois resumos.
    const { data: claimed } = await db().from('owner_watch_settings').update({ last_summary_day: today })
        .eq('user_id', acct.userId).or(`last_summary_day.is.null,last_summary_day.lt.${today}`).select('user_id');
    if (!claimed?.length) return false;
    const revert = () => db().from('owner_watch_settings').update({ last_summary_day: acct.settings.last_summary_day }).eq('user_id', acct.userId);
    try {
        const data = await buildSummary(acct, ctx, facts);
        const res = await deliverOwner(acct, ctx, summaryMessage(data), { ...summaryPush(data), url: '/dashboard', tag: 'resumo' }, 'Resumo diário');
        if (shouldRetry(acct, res)) {
            await revert();
            return false;
        }
        return true;
    } catch (err) {
        console.error('[VIGIA] Resumo diário falhou:', errMsg(err));
        await revert();
        return false;
    }
}

/* ─── Uma conta ─────────────────────────────────────────────────────────────── */

async function runAccount(acct: Account, ctx: RunCtx): Promise<{ sent: number; resolved: number; summary: boolean }> {
    const s = acct.settings;
    const due = summaryDue(s, ctx.now);
    const needAds = s.vigia_on || s.ad_alert_on || due;
    const [ads, wallet] = await Promise.all([
        needAds ? loadAds(acct.userId) : Promise.resolve(null),
        s.vigia_on ? db().from('ai_wallets').select('mode').eq('user_id', acct.userId).maybeSingle() : Promise.resolve({ data: null }),
    ]);
    const facts: Facts = {
        ads,
        waiting: s.vigia_on || due ? await waitingFacts(acct, ctx).catch(() => null) : null,
        orders: s.vigia_on || due ? await orderFacts(acct, ctx).catch(() => null) : null,
        adsList: null,
        sellsTracked: s.ad_alert_on || due ? await hasTrackedSales(acct.userId) : false,
    };
    if ((s.ad_alert_on || due) && facts.sellsTracked) facts.adsList = await adsFacts(acct, ads, ctx).catch(() => null);
    // Sem vendas registradas: conferido e sem alerta (fecha algum que tenha ficado aberto).
    if (s.ad_alert_on && !facts.sellsTracked) facts.adsList = [];

    const parts: Evaluation[] = [];
    if (s.vigia_on) {
        parts.push(numbersEvaluation(acct, ctx));
        parts.push(await checkMeta(acct, ctx).catch(() => emptyEvaluation()));
        parts.push(await checkSends(acct, ctx).catch(() => emptyEvaluation()));
        if (facts.waiting) parts.push(waitingEvaluation(facts.waiting, ctx));
        if (facts.orders) parts.push(facts.orders.ev);
        parts.push(adsReadEvaluation(ads, ctx));
        parts.push(openaiEvaluation(acct, (wallet.data as { mode?: string } | null)?.mode || null));
        if (acct.isAdmin && ctx.platform) parts.push(ctx.platform);
    }
    if (s.ad_alert_on && facts.adsList) parts.push(adsEvaluation(facts.adsList));

    // Chave desligada na tela: os alertas daquele tipo fecham em silêncio.
    const silent = new Set<AlertKind>(ALL_KINDS.filter(k => {
        const r = KIND_RULES[k];
        return (r.feature === 'vigia' && !s.vigia_on) || (r.feature === 'anuncio' && !s.ad_alert_on) || (r.adminOnly === true && !acct.isAdmin);
    }));
    const result = await reconcile(acct, mergeEvaluations(...parts), silent, ctx);
    if (s.vigia_on) await db().from('owner_watch_settings').update({ last_run_at: ctx.now.toISOString() }).eq('user_id', acct.userId);
    const summary = due ? await sendDailySummary(acct, ctx, facts) : false;
    return { ...result, summary };
}

/* ─── Rodada ────────────────────────────────────────────────────────────────── */

export interface VigiaRunResult {
    accounts: number;
    alerts: number;
    resolved: number;
    summaries: number;
    errors: number;
    missingTable?: boolean;
}

/**
 * Uma rodada do Vigia. Sem `userId`: todas as contas com alguma chave ligada (cron).
 * Com `userId`: só aquela conta ("Conferir agora" na tela), conferindo a Meta também.
 */
export async function runVigia(opts: { now?: Date; userId?: string; forceMeta?: boolean } = {}): Promise<VigiaRunResult> {
    const now = opts.now || new Date();
    let q = db().from('owner_watch_settings').select(SETTINGS_COLS).or('vigia_on.eq.true,summary_on.eq.true,ad_alert_on.eq.true');
    if (opts.userId) q = q.eq('user_id', opts.userId);
    const { data: rows, error } = await q;
    if (error) {
        if (isMissingTable(error)) return { accounts: 0, alerts: 0, resolved: 0, summaries: 0, errors: 0, missingTable: true };
        throw new Error(`Não deu para ler a configuração do Vigia: ${error.message}`);
    }
    const accounts = await loadAccounts((rows || []) as Record<string, unknown>[]);
    if (!accounts.length) return { accounts: 0, alerts: 0, resolved: 0, summaries: 0, errors: 0 };

    // Números do QR Code a conferir: os que estão como conectados e os que já têm alerta aberto.
    const toCheck = accounts.filter(a => a.settings.vigia_on).flatMap(a => a.instances.filter(i =>
        !isMeta(i) && (i.status === 'connected' || a.open.some(o => o.kind === 'numero_desconectado' && o.ref === i.id))));
    const live = await checkLive(toCheck);
    for (const i of toCheck) {
        if (live.get(i.id)?.state === 'open' && i.status !== 'connected') {
            await db().from('whatsapp_instances').update({ status: 'connected', updated_at: now.toISOString() }).eq('id', i.id);
            i.status = 'connected';
        }
    }

    const ctx: RunCtx = { now, live, metaRound: opts.forceMeta === true || now.getUTCMinutes() % 30 < 5, platform: null };
    if (accounts.some(a => a.isAdmin && a.settings.vigia_on)) {
        ctx.platform = await platformEvaluation(ctx).catch(err => {
            console.error('[VIGIA] Conferência da plataforma falhou:', errMsg(err));
            return null;
        });
    }

    const out: VigiaRunResult = { accounts: accounts.length, alerts: 0, resolved: 0, summaries: 0, errors: 0 };
    for (const acct of accounts) {
        try {
            const r = await runAccount(acct, ctx);
            out.alerts += r.sent;
            out.resolved += r.resolved;
            out.summaries += r.summary ? 1 : 0;
        } catch (err) {
            out.errors++;
            console.error(`[VIGIA] Falha na conta ${acct.userId.slice(0, 8)}:`, errMsg(err));
        }
    }

    // Limpeza: alertas fechados há mais de 30 dias (uma vez por hora).
    if (!opts.userId && now.getUTCMinutes() < 5) {
        await db().from('owner_alerts').delete().lt('resolved_at', iso(now.getTime() - 30 * 86_400_000));
    }
    return out;
}

/* ─── Tela ──────────────────────────────────────────────────────────────────── */

export interface WatchOverview {
    tableReady: boolean;
    settings: WatchSettings;
    ownerPhone: string | null;
    devices: number;
    isAdmin: boolean;
    hasAds: boolean;
    /** A conta registra vendas no CRM (sem isso o alerta de anúncio não serve). */
    hasSales: boolean;
    open: { kind: AlertKind; title: string; detail: string | null; first_seen_at: string; alerted_at: string | null }[];
    recent: { kind: AlertKind; title: string; first_seen_at: string; alerted_at: string | null; resolved_at: string | null }[];
}

export async function watchOverview(userId: string): Promise<WatchOverview> {
    const [settings, profile, devices, ads, open, recent, hasSales] = await Promise.all([
        db().from('owner_watch_settings').select(SETTINGS_COLS).eq('user_id', userId).maybeSingle(),
        db().from('profiles').select('is_admin, notification_whatsapp').eq('id', userId).maybeSingle(),
        db().from('push_subscriptions').select('id', { count: 'exact', head: true }).eq('user_id', userId),
        loadAds(userId),
        db().from('owner_alerts').select('kind, title, detail, first_seen_at, alerted_at').eq('user_id', userId).is('resolved_at', null).order('first_seen_at', { ascending: false }).limit(30),
        db().from('owner_alerts').select('kind, title, first_seen_at, alerted_at, resolved_at').eq('user_id', userId).not('alerted_at', 'is', null).order('last_seen_at', { ascending: false }).limit(8),
        hasTrackedSales(userId),
    ]);
    const p = profile.data as { is_admin?: boolean; notification_whatsapp?: string | null } | null;
    return {
        tableReady: !isMissingTable(settings.error),
        settings: normalizeSettings(settings.data as Record<string, unknown> | null),
        ownerPhone: p?.notification_whatsapp?.trim() || null,
        devices: devices.count || 0,
        isAdmin: p?.is_admin === true,
        hasAds: adsConfigured(ads),
        hasSales,
        open: (open.data || []) as WatchOverview['open'],
        recent: (recent.data || []) as WatchOverview['recent'],
    };
}

export interface WatchSettingsInput {
    vigiaOn: boolean;
    summaryOn: boolean;
    summaryHour: number;
    adAlertOn: boolean;
    adSpendLimit: number;
    adConversationLimit: number;
    askOwnerOn?: boolean;
    socioOn?: boolean;
}

export async function saveWatchSettings(userId: string, input: WatchSettingsInput): Promise<void> {
    const { error } = await db().from('owner_watch_settings').upsert({
        user_id: userId,
        vigia_on: input.vigiaOn,
        summary_on: input.summaryOn,
        summary_hour: input.summaryHour,
        ad_alert_on: input.adAlertOn,
        ad_spend_limit: input.adSpendLimit,
        ad_conversation_limit: input.adConversationLimit,
        ...(input.askOwnerOn === undefined ? {} : { ask_owner_on: input.askOwnerOn }),
        ...(input.socioOn === undefined ? {} : { socio_on: input.socioOn }),
        updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id' });
    if (error) throw new Error(isMissingTable(error) ? 'O Vigia ainda não foi ativado no banco de dados.' : error.message);
}

/** "Mandar o resumo agora" na tela: monta o resumo de ontem e manda (não conta como o do dia). */
export async function sendSummaryNow(userId: string, now: Date = new Date()): Promise<{ whatsapp: boolean; push: number; noPhone: boolean }> {
    const { data: row } = await db().from('owner_watch_settings').select(SETTINGS_COLS).eq('user_id', userId).maybeSingle();
    const [acct] = await loadAccounts([{ ...(row || {}), user_id: userId }]);
    if (!acct) throw new Error('Conta não encontrada.');
    const ctx: RunCtx = { now, live: new Map(), metaRound: false, platform: null };
    const ads = await loadAds(userId);
    const facts: Facts = {
        ads,
        waiting: await waitingFacts(acct, ctx).catch(() => null),
        orders: await orderFacts(acct, ctx).catch(() => null),
        adsList: null,
        sellsTracked: await hasTrackedSales(userId),
    };
    if (facts.sellsTracked) facts.adsList = await adsFacts(acct, ads, ctx).catch(() => null);
    const data = await buildSummary(acct, ctx, facts);
    const res = await deliverOwner(acct, ctx, summaryMessage(data), { ...summaryPush(data), url: '/dashboard', tag: 'resumo' }, 'Resumo diário (teste)');
    return { ...res, noPhone: !acct.ownerPhone };
}
