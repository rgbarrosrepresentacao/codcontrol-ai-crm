/**
 * Vigia e Resumo diário — regras puras (sem banco e sem internet), para dar para testar.
 *
 * O Vigia confere de 5 em 5 minutos se algo quebrou e avisa o dono no WhatsApp e no celular.
 * Cada problema vira um "alerta aberto": é avisado uma vez só e, quando volta ao normal,
 * fecha (com aviso de "resolvido" só onde isso ajuda). Nada aqui pausa, liga ou apaga coisa
 * nenhuma: o Vigia só olha e avisa.
 */
import { spDay } from '@/services/ads/profit';

/* ─── Tipos de alerta ───────────────────────────────────────────────────────── */

export type AlertKind =
    | 'numero_desconectado'
    | 'meta_chave'
    | 'meta_bloqueado'
    | 'meta_qualidade'
    | 'envio_falhando'
    | 'cliente_esperando'
    | 'pedido_para_lancar'
    | 'entrega_sem_noticia'
    | 'anuncios_sem_leitura'
    | 'openai_chave'
    | 'anuncio_sem_pedido'
    | 'servidor_whatsapp'
    | 'fila_parada'
    | 'kiwify_recusado'
    | 'cadastro_parado';

export interface KindRule {
    /** Minutos que o problema precisa durar antes do aviso (evita alarme por uma piscada). */
    confirmMinutes: number;
    /** Lembrete de trabalho: só avisa das 8h às 21h. O que quebra avisa a qualquer hora. */
    businessHoursOnly: boolean;
    /** Avisa "resolvido" quando volta ao normal. */
    notifyRecovery: boolean;
    /** Vários itens do mesmo tipo saem numa lista só (pedidos, clientes, anúncios...). */
    list: boolean;
    /** Faz parte de qual chave da tela. */
    feature: 'vigia' | 'anuncio';
    /** Só para a conta de administrador da plataforma. */
    adminOnly?: boolean;
}

export const KIND_RULES: Record<AlertKind, KindRule> = {
    numero_desconectado: { confirmMinutes: 10, businessHoursOnly: false, notifyRecovery: true, list: false, feature: 'vigia' },
    meta_chave: { confirmMinutes: 0, businessHoursOnly: false, notifyRecovery: true, list: false, feature: 'vigia' },
    meta_bloqueado: { confirmMinutes: 0, businessHoursOnly: false, notifyRecovery: true, list: false, feature: 'vigia' },
    meta_qualidade: { confirmMinutes: 0, businessHoursOnly: true, notifyRecovery: true, list: false, feature: 'vigia' },
    envio_falhando: { confirmMinutes: 0, businessHoursOnly: false, notifyRecovery: true, list: false, feature: 'vigia' },
    cliente_esperando: { confirmMinutes: 0, businessHoursOnly: false, notifyRecovery: false, list: true, feature: 'vigia' },
    pedido_para_lancar: { confirmMinutes: 0, businessHoursOnly: true, notifyRecovery: false, list: true, feature: 'vigia' },
    entrega_sem_noticia: { confirmMinutes: 0, businessHoursOnly: true, notifyRecovery: false, list: true, feature: 'vigia' },
    // A leitura roda de hora em hora: só avisa se falhar duas vezes seguidas.
    anuncios_sem_leitura: { confirmMinutes: 65, businessHoursOnly: true, notifyRecovery: true, list: false, feature: 'vigia' },
    openai_chave: { confirmMinutes: 0, businessHoursOnly: false, notifyRecovery: true, list: false, feature: 'vigia' },
    anuncio_sem_pedido: { confirmMinutes: 0, businessHoursOnly: true, notifyRecovery: false, list: true, feature: 'anuncio' },
    servidor_whatsapp: { confirmMinutes: 10, businessHoursOnly: false, notifyRecovery: true, list: false, feature: 'vigia', adminOnly: true },
    fila_parada: { confirmMinutes: 0, businessHoursOnly: false, notifyRecovery: true, list: false, feature: 'vigia', adminOnly: true },
    kiwify_recusado: { confirmMinutes: 0, businessHoursOnly: false, notifyRecovery: false, list: true, feature: 'vigia', adminOnly: true },
    cadastro_parado: { confirmMinutes: 0, businessHoursOnly: true, notifyRecovery: false, list: true, feature: 'vigia', adminOnly: true },
};

export const ALL_KINDS = Object.keys(KIND_RULES) as AlertKind[];

const EMOJI: Record<AlertKind, string> = {
    numero_desconectado: '📵',
    meta_chave: '🔑',
    meta_bloqueado: '⛔',
    meta_qualidade: '🟥',
    envio_falhando: '⚠️',
    cliente_esperando: '⏳',
    pedido_para_lancar: '📦',
    entrega_sem_noticia: '🚚',
    anuncios_sem_leitura: '📣',
    openai_chave: '🤖',
    anuncio_sem_pedido: '📉',
    servidor_whatsapp: '🛑',
    fila_parada: '🧩',
    kiwify_recusado: '💳',
    cadastro_parado: '🙋',
};

/** Título do bloco quando o tipo sai em lista. */
const LIST_HEADER: Partial<Record<AlertKind, (n: number) => string>> = {
    cliente_esperando: n => (n === 1 ? '1 cliente sem resposta há mais de 10 min' : `${n} clientes sem resposta há mais de 10 min`),
    pedido_para_lancar: n => (n === 1 ? '1 pedido esperando você lançar na Logzz' : `${n} pedidos esperando você lançar na Logzz`),
    entrega_sem_noticia: n => (n === 1 ? '1 entrega sem notícia da Logzz' : `${n} entregas sem notícia da Logzz`),
    anuncio_sem_pedido: n => (n === 1 ? '1 anúncio gastando sem trazer pedido' : `${n} anúncios gastando sem trazer pedido`),
    kiwify_recusado: n => (n === 1 ? '1 aviso da Kiwify foi recusado' : `${n} avisos da Kiwify foram recusados`),
    cadastro_parado: n => (n === 1 ? '1 pessoa começou o cadastro e não terminou' : `${n} pessoas começaram o cadastro e não terminaram`),
};

/** O que fazer, no fim do bloco em lista. */
const LIST_ADVICE: Partial<Record<AlertKind, string>> = {
    cliente_esperando: 'A IA está ligada e não respondeu. Responda pelo Chat ao Vivo e veja se a IA está funcionando (créditos ou chave da OpenAI).',
    pedido_para_lancar: 'Depois de lançar, a Logzz avisa o CodControl sozinha. Se já lançou, marque como lançado em Pedidos.',
    entrega_sem_noticia: 'Confira na Logzz como está a entrega. Se a Logzz parou de avisar, veja em Pedidos → Ligar à Logzz se o link continua ligado.',
    anuncio_sem_pedido: 'Veja se vale pausar ou trocar o anúncio. O CodControl não pausa nada sozinho.',
    kiwify_recusado: 'A senha do aviso não confere. Se alguém pagou, a conta pode não ter sido liberada: confira se o token do webhook na Kiwify é o mesmo que está no Coolify. Se foi um teste seu, pode ignorar.',
    cadastro_parado: 'Pode ter sido falha no código ou a pessoa desistiu. Se quiser, fale com ela.',
};

/* ─── Problemas e conferência ───────────────────────────────────────────────── */

export interface Problem {
    kind: AlertKind;
    /** O que exatamente: número, pedido, anúncio... ('' quando é um problema só). */
    ref: string;
    /** Linha curta (tela e aviso). Nos tipos em lista, é a linha do item. */
    title: string;
    /** Explicação e o que fazer. Nos tipos em lista pode ficar vazio. */
    detail: string;
}

/**
 * Resultado de uma conferência: os problemas achados e o que foi de fato conferido.
 * Se uma conferência não deu para fazer (servidor fora, Meta sem responder), o tipo
 * não entra em `evaluated` e os alertas abertos dele ficam como estão.
 */
export interface Evaluation {
    /** "tipo|ref" ou "tipo|*" (todos daquele tipo foram conferidos). */
    evaluated: Set<string>;
    problems: Problem[];
}

export const keyOf = (kind: string, ref: string) => `${kind}|${ref}`;

export function emptyEvaluation(): Evaluation {
    return { evaluated: new Set(), problems: [] };
}

export function mergeEvaluations(...parts: Evaluation[]): Evaluation {
    const out = emptyEvaluation();
    for (const p of parts) {
        p.evaluated.forEach(k => out.evaluated.add(k));
        out.problems.push(...p.problems);
    }
    return out;
}

export interface OpenAlert {
    id: string;
    kind: AlertKind;
    ref: string;
    title: string;
    first_seen_at: string;
    alerted_at: string | null;
}

export interface AlertPlan {
    /** Problemas presentes agora (abre ou mantém aberto). */
    present: Problem[];
    /** Alertas abertos que voltaram ao normal. */
    resolve: { id: string; announce: boolean }[];
}

/**
 * Compara os alertas abertos com a conferência de agora.
 * `silentKinds`: tipos desligados na tela — fecham sem aviso de "resolvido".
 */
export function planAlerts(open: OpenAlert[], ev: Evaluation, silentKinds: Set<AlertKind> = new Set()): AlertPlan {
    const presentKeys = new Set(ev.problems.map(p => keyOf(p.kind, p.ref)));
    const resolve: AlertPlan['resolve'] = [];
    for (const a of open) {
        if (presentKeys.has(keyOf(a.kind, a.ref))) continue;
        const checked = ev.evaluated.has(keyOf(a.kind, a.ref)) || ev.evaluated.has(keyOf(a.kind, '*'));
        const off = silentKinds.has(a.kind);
        if (!checked && !off) continue;
        resolve.push({ id: a.id, announce: !off && !!a.alerted_at && KIND_RULES[a.kind]?.notifyRecovery === true });
    }
    // Um problema repetido na mesma conferência conta uma vez só.
    const seen = new Set<string>();
    const present = ev.problems.filter(p => {
        const k = keyOf(p.kind, p.ref);
        if (seen.has(k) || silentKinds.has(p.kind)) return false;
        seen.add(k);
        return true;
    });
    return { present, resolve };
}

/** Hora de São Paulo (0–23). SP é UTC-3 o ano todo. */
export function spHour(now: Date): number {
    return (now.getUTCHours() + 21) % 24;
}

/** Horário de lembretes de trabalho: das 8h às 21h (São Paulo). */
export function isBusinessHours(now: Date): boolean {
    const h = spHour(now);
    return h >= 8 && h < 21;
}

/** Folga para a diferença de relógio entre o banco e o servidor (e o atraso de cada rodada). */
const CLOCK_SLACK_MS = 90_000;

/** Já é hora de avisar este alerta aberto? */
export function isDue(row: { kind: AlertKind; first_seen_at: string; alerted_at: string | null }, now: Date): boolean {
    if (row.alerted_at) return false;
    const rule = KIND_RULES[row.kind];
    if (!rule) return false;
    const need = rule.confirmMinutes * 60_000 - CLOCK_SLACK_MS;
    const age = now.getTime() - new Date(row.first_seen_at).getTime();
    if (need > 0 && age < need) return false;
    return !rule.businessHoursOnly || isBusinessHours(now);
}

/* ─── Textos dos avisos ─────────────────────────────────────────────────────── */

/** Aviso do Vigia com todos os problemas novos de uma rodada (uma mensagem só). */
export function alertMessage(problems: Problem[]): string {
    const blocks: string[] = [];
    const order = ALL_KINDS.filter(k => problems.some(p => p.kind === k));
    for (const kind of order) {
        const items = problems.filter(p => p.kind === kind);
        const rule = KIND_RULES[kind];
        if (rule.list) {
            const shown = items.slice(0, 6).map(p => `• ${p.title}`);
            if (items.length > 6) shown.push(`• e mais ${items.length - 6}`);
            blocks.push([`${EMOJI[kind]} *${LIST_HEADER[kind]?.(items.length) || kind}*`, ...shown, LIST_ADVICE[kind] || ''].filter(Boolean).join('\n'));
        } else {
            for (const p of items) blocks.push([`${EMOJI[kind]} *${p.title}*`, p.detail].filter(Boolean).join('\n'));
        }
    }
    return ['🚨 *Vigia do CodControl*', ...blocks].join('\n\n');
}

/** Aviso de "voltou ao normal". */
export function recoveryMessage(titles: string[]): string {
    return ['✅ *Vigia do CodControl: voltou ao normal*', ...titles.map(t => `• ${t}`)].join('\n');
}

/** Linha curta para o aviso no celular. */
export function pushSummary(problems: Problem[]): { title: string; body: string } {
    const first = problems[0];
    const rule = first ? KIND_RULES[first.kind] : null;
    const head = first
        ? rule?.list
            ? LIST_HEADER[first.kind]?.(problems.filter(p => p.kind === first.kind).length) || first.title
            : first.title
        : 'Aviso do Vigia';
    const others = first && rule?.list ? problems.filter(p => p.kind !== first.kind).length : problems.length - 1;
    return { title: `🚨 ${head}`, body: others > 0 ? `E mais ${others} aviso(s). Toque para ver.` : 'Toque para ver no CodControl.' };
}

/* ─── Formatação ────────────────────────────────────────────────────────────── */

export const brl = (v: number) => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/ /g, ' ');

/** "há 14 min", "há 3 h", "há 2 dias". */
export function ago(fromIso: string, now: Date): string {
    const min = Math.max(0, Math.floor((now.getTime() - new Date(fromIso).getTime()) / 60_000));
    if (min < 60) return `há ${min} min`;
    const h = Math.floor(min / 60);
    if (h < 48) return `há ${h} h`;
    return `há ${Math.floor(h / 24)} dias`;
}

/** AAAA-MM-DD → DD/MM. */
export function ddmm(day: string): string {
    const [, m, d] = day.split('-');
    return d && m ? `${d}/${m}` : day;
}

export function clip(s: string | null | undefined, n: number): string {
    const one = (s || '').replace(/\s+/g, ' ').trim();
    return one.length > n ? `${one.slice(0, n - 1).trimEnd()}…` : one;
}

/** Esconde o meio do número: (98) ****-6359. */
export function maskPhone(phone: string | null | undefined): string {
    let d = (phone || '').replace(/\D/g, '');
    if (d.startsWith('55') && d.length >= 12) d = d.slice(2);
    if (d.length < 8) return phone || '';
    return `(${d.slice(0, 2)}) ****-${d.slice(-4)}`;
}

/* ─── Clientes esperando resposta ───────────────────────────────────────────── */

export interface ChatMessage {
    id: string;
    contact_id: string | null;
    instance_id: string | null;
    from_me: boolean;
    status: string | null;
    created_at: string;
    type: string | null;
    content: string | null;
}

export interface WaitingClient {
    contact_id: string;
    instance_id: string | null;
    /** Primeira mensagem da cliente que ficou sem resposta (marca o "episódio"). */
    first_message_id: string;
    since: string;
    minutes: number;
    /** Trecho da última mensagem dela. */
    snippet: string;
}

function snippetOf(m: ChatMessage): string {
    if (m.type === 'audio') return '🎤 áudio';
    if (m.type === 'image') return '📷 foto';
    if (m.type === 'video') return '🎬 vídeo';
    if (m.type === 'document') return '📄 arquivo';
    if (m.type === 'sticker') return 'figurinha';
    return `"${clip(m.content, 60) || '…'}"`;
}

/**
 * Clientes cuja última mensagem ficou sem resposta há pelo menos `minMinutes`.
 * Resposta que falhou ao sair (status failed) não conta como resposta.
 * Esperas mais velhas que `maxHours` ficam de fora (conversa já esfriou).
 */
export function waitingClients(messages: ChatMessage[], now: Date, opts: { minMinutes: number; maxHours: number }): WaitingClient[] {
    const byContact = new Map<string, ChatMessage[]>();
    for (const m of messages) {
        if (!m.contact_id) continue;
        const list = byContact.get(m.contact_id) || [];
        list.push(m);
        byContact.set(m.contact_id, list);
    }
    const out: WaitingClient[] = [];
    for (const [contactId, list] of byContact) {
        list.sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
        let lastAnswer = -1;
        list.forEach((m, i) => { if (m.from_me && m.status !== 'failed') lastAnswer = i; });
        const unanswered = list.slice(lastAnswer + 1).filter(m => !m.from_me);
        if (!unanswered.length) continue;
        const first = unanswered[0];
        const minutes = Math.floor((now.getTime() - Date.parse(first.created_at)) / 60_000);
        if (minutes < opts.minMinutes || minutes > opts.maxHours * 60) continue;
        out.push({
            contact_id: contactId,
            instance_id: first.instance_id,
            first_message_id: first.id,
            since: first.created_at,
            minutes,
            snippet: snippetOf(unanswered[unanswered.length - 1]),
        });
    }
    return out.sort((a, b) => b.minutes - a.minutes);
}

/* ─── Mensagens que não saem ────────────────────────────────────────────────── */

export interface SentMessage { status: string | null; error_message: string | null; error_code: string | null }

/** Envio com problema: pelo menos 3 falhas e 30% dos envios da janela. */
export function sendFailure(rows: SentMessage[]): { failed: number; total: number; topError: string | null } | null {
    const total = rows.length;
    const failedRows = rows.filter(r => r.status === 'failed');
    const failed = failedRows.length;
    if (failed < 3 || failed / Math.max(1, total) < 0.3) return null;
    const count = new Map<string, number>();
    for (const r of failedRows) {
        const e = clip(r.error_message || (r.error_code ? `código ${r.error_code}` : ''), 120);
        if (e) count.set(e, (count.get(e) || 0) + 1);
    }
    const topError = [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
    return { failed, total, topError };
}

/* ─── Número oficial (Meta) ─────────────────────────────────────────────────── */

/** Erro de chave da Meta (vencida, trocada ou revogada): código 190 (ou 102). */
export function isMetaTokenError(err: { code?: unknown } | null | undefined): boolean {
    const code = Number(err?.code);
    return code === 190 || code === 102;
}

export interface MetaHealth { state: 'AVAILABLE' | 'LIMITED' | 'BLOCKED' | null; reasons: string[] }

/** Lê o campo health_status da Meta (can_send_message: AVAILABLE, LIMITED ou BLOCKED). */
export function parseMetaHealth(body: unknown): MetaHealth {
    const hs = (body as { health_status?: { can_send_message?: unknown; entities?: unknown } } | null)?.health_status;
    const raw = typeof hs?.can_send_message === 'string' ? hs.can_send_message.toUpperCase() : null;
    const state = raw === 'AVAILABLE' || raw === 'LIMITED' || raw === 'BLOCKED' ? raw : null;
    const reasons: string[] = [];
    const entities = Array.isArray(hs?.entities) ? hs.entities as Record<string, unknown>[] : [];
    for (const e of entities) {
        if (e?.can_send_message !== 'BLOCKED') continue;
        for (const err of (Array.isArray(e.errors) ? e.errors : []) as Record<string, unknown>[]) {
            const text = [err?.error_description, err?.possible_solution].filter(x => typeof x === 'string' && x.trim()).join(' — ');
            if (text) reasons.push(clip(text, 220));
        }
    }
    return { state, reasons: [...new Set(reasons)].slice(0, 3) };
}

/* ─── Anúncio gastando sem pedido ───────────────────────────────────────────── */

export interface AdSpendDay { ad_id: string; ad_name: string | null; day: string; spend: number }
/** Cliente que veio do anúncio (quando chegou). */
export interface AdLead { ad_id: string; at: string }
/** Pedido de cliente que veio do anúncio (sem os cancelados). */
export interface AdOrder { ad_id: string; order_id: string; at: string }
export interface AdLimits { spend: number; conversations: number }

export interface AdWithoutOrder {
    ad_id: string;
    name: string;
    spend: number;
    conversations: number;
    /** Desde quando conta: dia do último pedido ou do primeiro gasto. */
    since: string;
    sinceLastOrder: boolean;
    /** 1 = passou do limite; 2 = passou do dobro. */
    level: 1 | 2;
    /** Muda quando chega pedido novo (aí a conta recomeça). */
    marker: string;
}

/**
 * Anúncios ativos (com gasto hoje ou ontem) que, desde o último pedido (ou desde que
 * começaram), gastaram o limite em reais OU trouxeram o limite de conversas, sem nenhum pedido.
 */
export function adsWithoutOrders(input: {
    spend: AdSpendDay[];
    leads: AdLead[];
    orders: AdOrder[];
    limits: AdLimits;
    today: string;
    yesterday: string;
}): AdWithoutOrder[] {
    const spendLimit = input.limits.spend > 0 ? input.limits.spend : Infinity;
    const convLimit = input.limits.conversations > 0 ? input.limits.conversations : Infinity;
    const byAd = new Map<string, AdSpendDay[]>();
    for (const r of input.spend) {
        if (!r.ad_id) continue;
        const list = byAd.get(r.ad_id) || [];
        list.push({ ...r, spend: Number(r.spend) || 0 });
        byAd.set(r.ad_id, list);
    }
    const out: AdWithoutOrder[] = [];
    for (const [adId, days] of byAd) {
        const active = days.some(d => (d.day === input.today || d.day === input.yesterday) && d.spend > 0);
        if (!active) continue;
        const orders = input.orders.filter(o => o.ad_id === adId).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
        const last = orders[0] || null;
        const lastDay = last ? spDay(new Date(last.at)) : null;
        const spent = days.filter(d => d.spend > 0 && (!lastDay || d.day > lastDay));
        const spend = Math.round(spent.reduce((s, d) => s + d.spend, 0) * 100) / 100;
        const conversations = input.leads.filter(l => l.ad_id === adId && (!last || Date.parse(l.at) > Date.parse(last.at))).length;
        const level = spend >= 2 * spendLimit || conversations >= 2 * convLimit ? 2
            : spend >= spendLimit || conversations >= convLimit ? 1 : 0;
        if (!level) continue;
        const named = [...days].sort((a, b) => (a.day < b.day ? 1 : -1)).find(d => d.ad_name?.trim());
        const firstSpend = spent.map(d => d.day).sort()[0] || input.today;
        out.push({
            ad_id: adId,
            name: named?.ad_name?.trim() || adId,
            spend,
            conversations,
            since: lastDay || firstSpend,
            sinceLastOrder: !!last,
            level,
            marker: last?.order_id || 'nenhum',
        });
    }
    return out.sort((a, b) => b.spend - a.spend);
}

/** Linha do anúncio no aviso e no resumo. */
export function adLine(a: AdWithoutOrder): string {
    const conv = a.conversations === 1 ? '1 conversa' : `${a.conversations} conversas`;
    const since = a.sinceLastOrder ? `desde o último pedido (${ddmm(a.since)})` : `desde ${ddmm(a.since)}`;
    return `"${clip(a.name, 40)}": ${brl(a.spend)} e ${conv}, nenhum pedido ${since}`;
}

/* ─── Resumo das 8h ─────────────────────────────────────────────────────────── */

export interface SummaryData {
    /** Dia do resumo (ontem), AAAA-MM-DD. */
    day: string;
    newContacts: number;
    newFromAds: number;
    orders: number;
    ordersValue: number;
    /** null = conta sem anúncios ligados. */
    spend: number | null;
    profit7d: { profit: number; forecast: number } | null;
    delivered: number;
    frustrated: number;
    canceled: number;
    deliveriesToday: number;
    toLaunch: number;
    /** Pedidos "Do meu jeito" esperando envio (não vão para a Logzz). */
    toSend?: number;
    /** Clientes esperando uma pessoa (IA pausada ou desligada). */
    waitingForYou: number;
    /** IA ligada e não respondeu. */
    aiMissed: number;
    adsWithoutOrders: AdWithoutOrder[];
    vigiaOn: boolean;
    openProblems: string[];
    /** Saldo dos Créditos CodControl (só no modo créditos). */
    credits: string | null;
    /** Hora (SP) do envio, para o "bom dia / boa tarde". Padrão: 8. */
    hour?: number;
    /** false = a conta vende por link e ainda não registra pedidos no CRM: a linha de pedidos some. */
    tracksOrders?: boolean;
}

export function summaryMessage(d: SummaryData): string {
    const h = d.hour ?? 8;
    const hello = h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
    const lines: string[] = [`☀️ *${hello}! Resumo de ontem (${ddmm(d.day)})*`, ''];
    const tracks = d.tracksOrders !== false;
    const quiet = d.newContacts === 0 && d.orders === 0 && !(d.spend && d.spend > 0);
    if (quiet) {
        lines.push(tracks ? 'Ontem foi um dia parado: nenhuma conversa nova e nenhum pedido.' : 'Ontem foi um dia parado: nenhuma conversa nova.');
    } else {
        lines.push(`💬 Conversas novas: *${d.newContacts}*${d.newFromAds > 0 ? ` (${d.newFromAds} de anúncio)` : ''}`);
        if (tracks) lines.push(`🛒 Pedidos: *${d.orders}*${d.orders > 0 ? ` · ${brl(d.ordersValue)}` : ''}`);
        if (d.spend !== null) {
            const perOrder = !tracks
                ? (d.newFromAds > 0 ? `${brl(d.spend / d.newFromAds)} por conversa` : '')
                : d.orders > 0 ? `${brl(d.spend / d.orders)} por pedido` : d.spend > 0 ? 'nenhum pedido' : 'sem gasto';
            lines.push(`📣 Anúncios: ${brl(d.spend)}${perOrder ? ` · ${perOrder}` : ''}`);
        }
    }
    const logzz = [
        d.delivered ? `${d.delivered} ${d.delivered === 1 ? 'entregue' : 'entregues'}` : '',
        d.frustrated ? `${d.frustrated} ${d.frustrated === 1 ? 'frustrado' : 'frustrados'}` : '',
        d.canceled ? `${d.canceled} ${d.canceled === 1 ? 'cancelado' : 'cancelados'}` : '',
    ].filter(Boolean);
    if (logzz.length) lines.push(`🚚 Logzz: ${logzz.join(' · ')}`);
    if (d.profit7d) lines.push(`💰 Lucro 7 dias (só entregues): ${brl(d.profit7d.profit)} · previsto ${brl(d.profit7d.forecast)}`);

    const today: string[] = [];
    if (d.deliveriesToday) today.push(`• ${d.deliveriesToday} ${d.deliveriesToday === 1 ? 'entrega marcada' : 'entregas marcadas'}`);
    if (d.toLaunch) today.push(`• ${d.toLaunch} ${d.toLaunch === 1 ? 'pedido para lançar' : 'pedidos para lançar'} na Logzz`);
    if (d.toSend) today.push(`• ${d.toSend} ${d.toSend === 1 ? 'pedido para enviar' : 'pedidos para enviar'}`);
    if (d.waitingForYou) today.push(`• ${d.waitingForYou} ${d.waitingForYou === 1 ? 'cliente esperando' : 'clientes esperando'} você responder`);
    if (d.aiMissed) today.push(`• ${d.aiMissed} ${d.aiMissed === 1 ? 'cliente ficou' : 'clientes ficaram'} sem resposta da IA`);
    lines.push('');
    if (today.length) lines.push('📋 *Para hoje*', ...today);
    else lines.push('📋 Nada pendente para hoje.');

    if (d.adsWithoutOrders.length) {
        lines.push('', '📉 *Anúncios sem pedido*', ...d.adsWithoutOrders.slice(0, 4).map(a => `• ${adLine(a)}`));
        if (d.adsWithoutOrders.length > 4) lines.push(`• e mais ${d.adsWithoutOrders.length - 4}`);
    }

    const tail: string[] = [];
    if (d.vigiaOn) {
        tail.push(d.openProblems.length
            ? `🛡️ Vigia: ${d.openProblems.length === 1 ? '1 problema aberto' : `${d.openProblems.length} problemas abertos`}: ${d.openProblems.slice(0, 3).join('; ')}`
            : '🛡️ Vigia: tudo funcionando.');
    }
    if (d.credits) tail.push(`💳 Créditos de IA: ${d.credits}`);
    if (tail.length) lines.push('', ...tail);
    return lines.join('\n');
}

/** Linha curta do resumo para o aviso no celular. */
export function summaryPush(d: SummaryData): { title: string; body: string } {
    const parts = [
        `${d.newContacts} ${d.newContacts === 1 ? 'conversa' : 'conversas'}`,
        d.tracksOrders !== false ? `${d.orders} ${d.orders === 1 ? 'pedido' : 'pedidos'}` : '',
        d.spend !== null ? `${brl(d.spend)} em anúncios` : '',
    ].filter(Boolean);
    return { title: `☀️ Resumo de ontem (${ddmm(d.day)})`, body: parts.join(' · ') };
}
