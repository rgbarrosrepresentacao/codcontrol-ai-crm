/**
 * Regras puras do atendimento (sem banco, sem rede) — testáveis com Vitest.
 * Pacote 1: deduplicação, pausa da IA, opt-out, pedido de atendente,
 * contexto temporal, origem do anúncio e saneamento de tags.
 */
import crypto from 'crypto';

export const TIMEZONE_BR = 'America/Sao_Paulo';

/** Extrai o texto "cru" de uma mensagem no formato Evolution (ou Meta normalizado). */
export function getRawText(body: any): string {
    const msg = body?.data?.message || {};
    return msg.conversation || msg.extendedTextMessage?.text || '';
}

/**
 * Chaves de deduplicação de uma mensagem recebida.
 * - Sempre usa o ID original da mensagem.
 * - O hash de conteúdo (mesmo texto, mesmo contato, mesmo minuto) só é usado
 *   quando há texto. Áudio, foto sem legenda e figurinha não têm texto e
 *   geravam o mesmo hash, descartando a segunda mídia do cliente (bug B4).
 */
export function buildDedupKeys(remoteJid: string, messageId: string, rawText: string, now: Date = new Date()): string[] {
    const keys = [messageId];
    const text = (rawText || '').trim();
    if (text.length > 0) {
        const timeWindow = now.toISOString().slice(0, 16);
        const contentHash = crypto.createHash('md5').update(`${remoteJid}:${text}:${timeWindow}`).digest('hex');
        keys.push(`HASH_${contentHash}`);
    }
    return keys;
}

/**
 * Tags que pausam a IA. Só tags colocadas por uma decisão explícita
 * (pessoa assumiu, pedido fechado manualmente, cliente pediu para parar).
 * FECHADO e PERDIDO são classificações automáticas/Kanban e NÃO pausam mais
 * a IA: um cliente que comprou ou "sumiu" e volta a escrever deve ser atendido (bug B2).
 */
export const PAUSE_TAGS = ['HUMANO', 'PEDIDO_FECHADO', 'OPT_OUT'] as const;

export function shouldPauseAI(currentTag: string | null | undefined): boolean {
    return !!currentTag && (PAUSE_TAGS as readonly string[]).includes(currentTag);
}

/** Tags que o classificador automático pode gravar. */
export const CLASSIFIER_TAGS = [
    'FRIO', 'MORNO', 'QUENTE', 'COMPRADOR', 'LEAD_QUALIFICADO', 'NOVO_LEAD', 'EM_ATENDIMENTO',
    'QUALIFICADO', 'INTERESSADO', 'PROPOSTA_ENVIADA', 'AGUARDANDO_RESPOSTA', 'FECHADO', 'PERDIDO',
] as const;

/** Normaliza a saída do classificador; devolve null se não for uma tag conhecida. */
export function sanitizeClassifierTag(raw: string | null | undefined): string | null {
    if (!raw) return null;
    const tag = raw.trim().toUpperCase().replace(/[^A-Z_]/g, '');
    return (CLASSIFIER_TAGS as readonly string[]).includes(tag) ? tag : null;
}

/** Tags que nunca podem ser sobrescritas pelo classificador automático. */
export const PROTECTED_TAGS = ['HUMANO', 'PEDIDO_FECHADO', 'OPT_OUT', 'ATENCAO', 'SEM_COBERTURA'] as const;

/** Endereço fora da área de entrega do produto (consulta de CEP). Não pausa a IA:
 *  a cliente pode passar outro endereço. Sai dessa tag quando um CEP atendido aparece. */
export const NO_COVERAGE_TAG = 'SEM_COBERTURA';

export function canClassifierOverwrite(currentTag: string | null | undefined): boolean {
    return !currentTag || !(PROTECTED_TAGS as readonly string[]).includes(currentTag);
}

/** Botão "Reclassificar com IA" do CRM: não mexe em quem está com uma pessoa, pediu para parar ou comprou. */
export function canReclassify(currentTag: string | null | undefined): boolean {
    return canClassifierOverwrite(currentTag) && currentTag !== 'COMPRADOR' && currentTag !== 'FECHADO';
}

/** Etiqueta que fica depois de reclassificar: só uma conhecida, e nunca inventa venda. */
export function reclassifiedTag(currentTag: string | null | undefined, raw: unknown): string | null {
    const current = currentTag ?? null;
    if (!canReclassify(current)) return current;
    const tag = sanitizeClassifierTag(typeof raw === 'string' ? raw : null);
    return !tag || tag === 'COMPRADOR' || tag === 'FECHADO' ? current : tag;
}

/** Padrão antigo dos disparos (mantido para blast_contacts). */
export const OPT_OUT_REGEX = /^(sair|parar|stop|cancelar|nao quero|não quero|descadastrar|remover|bloquear|chega|para|pare)\s*[!.]*$/i;

/**
 * Opt-out para a IA e o follow-up. Mais restrito que o dos disparos:
 * "não quero", "cancelar" e "para" sozinhos costumam responder a uma oferta
 * ("não quero o kit de 3") e NÃO encerram o atendimento.
 */
const AI_OPT_OUT_EXACT = /^(sair|parar|stop|descadastrar|remover|bloquear|chega|pare|parem)\s*[!.]*$/i;
const AI_OPT_OUT_PHRASES = [
    /(^|\s)(para|pare|parem|parar) de (me )?(mandar|enviar|chamar)/i,
    /(^|\s)n[aã]o (quero|desejo) (mais )?(receber|mensagens?)/i,
    /(^|\s)me (tira|tire|remove|remova) (da|dessa|desta) lista/i,
    /(^|\s)n[aã]o me (mande|mandem|envie|enviem) mais/i,
];

export function isOptOut(text: string): boolean {
    const t = (text || '').trim();
    if (!t) return false;
    return AI_OPT_OUT_EXACT.test(t) || AI_OPT_OUT_PHRASES.some(r => r.test(t));
}

/** Pedido explícito para falar com uma pessoa. */
const HUMAN_REQUEST_REGEX = /\b(falar|conversar|chamar|quero|preciso|passa|passar|transferir|me (?:passa|transfere))\b[^.?!]{0,30}\b(atendente|humano|humana|pessoa( real)?|algu[eé]m( da equipe)?|vendedor(a)?|gerente|suporte)\b/i;
const HUMAN_DIRECT_REGEX = /^(atendente|humano|falar com (um |uma )?(atendente|humano|pessoa)|quero (um |uma )?(atendente|humano|pessoa))\s*[!.?]*$/i;

export function isHumanRequest(text: string): boolean {
    const t = (text || '').trim();
    if (!t) return false;
    return HUMAN_DIRECT_REGEX.test(t) || HUMAN_REQUEST_REGEX.test(t);
}

/** Contexto temporal no fuso de São Paulo, independentemente do fuso do servidor (bug B8). */
export function buildDateTimeContext(now: Date = new Date()): string {
    const date = now.toLocaleDateString('pt-BR', { timeZone: TIMEZONE_BR });
    const time = now.toLocaleTimeString('pt-BR', { timeZone: TIMEZONE_BR, hour: '2-digit', minute: '2-digit' });
    const weekday = now.toLocaleDateString('pt-BR', { timeZone: TIMEZONE_BR, weekday: 'long' });
    const tomorrow = brDayLabel(addDays(brToday(now), 1));
    const next = brDayLabel(nextBusinessDay(now));
    const week = Array.from({ length: 7 }, (_, i) => {
        const day = addDays(brToday(now), i + 1);
        return `${brDayLabel(day)}/${day.getUTCFullYear()} (faltam ${i + 1} dia${i ? 's' : ''})`;
    }).join('; ');
    return `\n[CONTEXTO TEMPORAL]\nData/Hora Atual: ${date} ${time}\nDia da Semana: ${weekday}\nAmanhã: ${tomorrow}\nPróximo dia útil (sem sábado, domingo e feriado nacional): ${next}.\nPróximos 7 dias (um dia da semana que a pessoa disser é o desta lista): ${week}.\nUse estes dias prontos; nunca calcule dia da semana por conta própria.\n`;
}

// ── Dias úteis (calendário de Brasília) ─────────────────────────────────────
/** Data de hoje em Brasília, como dia UTC à meia-noite (só para contar dias). */
function brToday(now: Date): Date {
    const [d, m, y] = now.toLocaleDateString('pt-BR', { timeZone: TIMEZONE_BR, day: '2-digit', month: '2-digit', year: 'numeric' }).split('/').map(Number);
    return new Date(Date.UTC(y, m - 1, d));
}

function addDays(day: Date, n: number): Date {
    return new Date(day.getTime() + n * 86_400_000);
}

/** Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher). */
function easterSunday(year: number): Date {
    const a = year % 19, b = Math.floor(year / 100), c = year % 100;
    const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31), dayOfMonth = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(Date.UTC(year, month - 1, dayOfMonth));
}

/** Feriado nacional (fixos + Sexta-feira Santa). */
export function isBrazilHoliday(day: Date): boolean {
    const md = `${String(day.getUTCMonth() + 1).padStart(2, '0')}-${String(day.getUTCDate()).padStart(2, '0')}`;
    if (['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25'].includes(md)) return true;
    const goodFriday = addDays(easterSunday(day.getUTCFullYear()), -2);
    return goodFriday.getTime() === day.getTime();
}

/** Próximo dia útil depois de hoje (Brasília): pula sábado, domingo e feriado nacional. */
export function nextBusinessDay(now: Date = new Date()): Date {
    let day = addDays(brToday(now), 1);
    while (day.getUTCDay() === 0 || day.getUTCDay() === 6 || isBrazilHoliday(day)) day = addDays(day, 1);
    return day;
}

const WEEKDAYS_PT = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
/** Ex.: "quinta-feira, 17/12". */
export function brDayLabel(day: Date): string {
    return `${WEEKDAYS_PT[day.getUTCDay()]}, ${String(day.getUTCDate()).padStart(2, '0')}/${String(day.getUTCMonth() + 1).padStart(2, '0')}`;
}

/**
 * Tira da resposta qualquer marcador interno que escapou ("[SEND_MEDIA:…]", "[MÍDIA ENVIADA: …]",
 * "[AVISAR_DONO]", "[PEDIDO REGISTRADO]"...). A cliente nunca pode ver esses textos.
 */
export function stripBotMarkers(text: string): string {
    return text
        .replace(/\[\s*[A-ZÁÉÍÓÚÂÊÔÃÕÇ][A-ZÁÉÍÓÚÂÊÔÃÕÇ_ ]{3,}(?::[^\]\n]*)?\]/g, '')
        .replace(/[ \t]{2,}/g, ' ')
        .replace(/[ \t]+\n/g, '\n')
        .trim();
}

export interface AdContext {
    source: 'ctwa_evolution' | 'ctwa_meta';
    sourceId: string | null;
    sourceUrl: string | null;
    title: string | null;
    ctwaClid: string | null;
}

/**
 * Lê os dados de anúncio Click-to-WhatsApp quando a plataforma os envia.
 * - Evolution/Baileys: contextInfo.externalAdReply (em extendedTextMessage ou na raiz da mensagem/data).
 * - Meta Cloud API (normalizado pelo nosso webhook): data.referral.
 * Os campos reais da Evolution v2.3.8 ainda precisam ser confirmados com um anúncio de teste.
 */
export function extractAdContext(body: any): AdContext | null {
    const data = body?.data || {};
    const msg = data.message || {};

    const referral = data.referral || body?.referral;
    if (referral && (referral.source_id || referral.source_url || referral.ctwa_clid)) {
        return {
            source: 'ctwa_meta',
            sourceId: referral.source_id || null,
            sourceUrl: referral.source_url || null,
            title: referral.headline || referral.body || null,
            ctwaClid: referral.ctwa_clid || null,
        };
    }

    const ctxCandidates = [
        msg.extendedTextMessage?.contextInfo,
        msg.contextInfo,
        msg.messageContextInfo,
        data.contextInfo,
    ];
    for (const ctx of ctxCandidates) {
        const ad = ctx?.externalAdReply;
        if (ad && (ad.sourceId || ad.sourceUrl || ad.ctwaClid || ad.title)) {
            return {
                source: 'ctwa_evolution',
                sourceId: ad.sourceId ? String(ad.sourceId) : null,
                sourceUrl: ad.sourceUrl || null,
                title: ad.title || null,
                ctwaClid: ad.ctwaClid || null,
            };
        }
    }
    return null;
}

/**
 * Objeto bruto do anúncio (referral da Meta ou externalAdReply da Evolution),
 * para log. Serve para confirmar os nomes reais dos campos com um anúncio de
 * teste (preparação P1.1). Remove a miniatura em base64, que é enorme.
 */
export function findRawAdPayload(body: any): { path: string; payload: Record<string, unknown> } | null {
    const data = body?.data || {};
    const msg = data.message || {};
    const candidates: [string, any][] = [
        ['data.referral', data.referral],
        ['referral', body?.referral],
        ['message.extendedTextMessage.contextInfo.externalAdReply', msg.extendedTextMessage?.contextInfo?.externalAdReply],
        ['message.contextInfo.externalAdReply', msg.contextInfo?.externalAdReply],
        ['message.messageContextInfo.externalAdReply', msg.messageContextInfo?.externalAdReply],
        ['data.contextInfo.externalAdReply', data.contextInfo?.externalAdReply],
    ];
    for (const [path, obj] of candidates) {
        if (obj && typeof obj === 'object') {
            const payload: Record<string, unknown> = {};
            for (const [k, v] of Object.entries(obj)) {
                if (/thumbnail|jpegThumbnail/i.test(k)) continue;
                payload[k] = typeof v === 'string' && v.length > 500 ? `${v.slice(0, 500)}…` : v;
            }
            return { path, payload };
        }
    }
    return null;
}

/** Texto curto gravado em contacts.origin_source e usado pela detecção de produto. */
export function formatOriginSource(ad: AdContext): string {
    const parts = ['anuncio'];
    if (ad.title) parts.push(`"${ad.title.slice(0, 80)}"`);
    if (ad.sourceId) parts.push(`id:${ad.sourceId}`);
    return parts.join(' ');
}

/**
 * Decide o nome a gravar num contato existente: só troca pelo pushName
 * se o nome atual ainda for automático (vazio, telefone ou o pushName antigo).
 * Assim, um nome editado no CRM não é sobrescrito (bug B7).
 */
export function resolveContactName(existing: { name?: string | null; push_name?: string | null; phone?: string | null }, pushName: string | null, phone: string): string {
    const current = (existing.name || '').trim();
    const isAuto = !current || current === existing.phone || current === phone || current === (existing.push_name || '').trim();
    if (isAuto) return pushName || current || phone;
    return current;
}

/** Status de contato que não pode ser rebaixado por uma nova mensagem. */
export function resolveContactStatus(currentStatus: string | null | undefined): string {
    return currentStatus === 'customer' ? 'customer' : 'active';
}

/** Compara segredos em tempo constante. */
export function safeEqual(a: string | null | undefined, b: string | null | undefined): boolean {
    if (!a || !b) return false;
    const ba = Buffer.from(a);
    const bb = Buffer.from(b);
    if (ba.length !== bb.length) return false;
    return crypto.timingSafeEqual(ba, bb);
}

/** Acrescenta o segredo do webhook à URL configurada na Evolution (P0.2). */
export function withWebhookToken(url: string, secret: string | null | undefined): string {
    if (!secret) return url;
    const u = new URL(url);
    u.searchParams.set('token', secret);
    return u.toString();
}

export type WebhookAuthResult = { allowed: boolean; verified: boolean; reason: string };

/**
 * Valida o segredo recebido no webhook da Evolution.
 * - Sem EVOLUTION_WEBHOOK_SECRET configurado: aceita (comportamento antigo) e avisa.
 * - Com segredo e token correto: aceita e marca como verificado.
 * - Com segredo e token ausente/errado: rejeita só se enforce=true (período de transição).
 */
export function checkEvolutionWebhookToken(received: string | null | undefined, secret: string | null | undefined, enforce: boolean): WebhookAuthResult {
    if (!secret) return { allowed: true, verified: false, reason: 'secret_not_configured' };
    if (safeEqual(received, secret)) return { allowed: true, verified: true, reason: 'ok' };
    return { allowed: !enforce, verified: false, reason: received ? 'invalid_token' : 'missing_token' };
}

/** Só os dígitos; número brasileiro sem DDI (10 ou 11 dígitos) ganha o 55 na frente. */
function brDigits(phone: string): string {
    const digits = phone.replace(/\D/g, '');
    return digits.length === 10 || digits.length === 11 ? `55${digits}` : digits;
}

/**
 * Número salvo pelo dono (ex: "98 99999-9999") para JID do WhatsApp (número oficial da Meta).
 * Para enviar pela Evolution, use toEvolutionNumber.
 */
export function toWhatsAppJid(phone: string): string {
    if (phone.includes('@')) return phone;
    return `${brDigits(phone)}@s.whatsapp.net`;
}

/**
 * Número digitado (do dono ou de quem se cadastra) para enviar pela Evolution:
 * só os dígitos, com 55. Assim a própria Evolution acha o endereço certo no
 * WhatsApp. Fora de SP, RJ e ES (DDD 31 em diante) quase todo celular está no
 * WhatsApp sem o "9" a mais; mandando o endereço pronto com o 9, a Evolution
 * achava que o número não existia e respondia "Bad Request".
 * Endereço que já veio do WhatsApp (com @) segue como está.
 */
export function toEvolutionNumber(phone: string): string {
    if (phone.includes('@')) return phone;
    return brDigits(phone);
}

/**
 * Converte a formatação "de site" que a IA às vezes usa para a do WhatsApp:
 * **negrito** → *negrito*, __itálico__ → _itálico_, "### Título" → *Título*,
 * [texto](link) → texto: link. Assim não aparecem asteriscos sobrando.
 */
/**
 * Divide a resposta da IA em balões (um por parágrafo). A partir do primeiro
 * parágrafo que contém `keepTogetherFrom` (ex: "Resumo do pedido"), o resto
 * vai num balão só: o resumo e o "Posso confirmar?" chegam juntos.
 */
export function splitIntoBubbles(reply: string, keepTogetherFrom?: string): string[] {
    // Frase que termina com ":" ("o endereço é:") vai no mesmo balão do que vem depois.
    const blocks: string[] = [];
    for (const b of reply.split('\n\n').map(x => x.trim()).filter(Boolean)) {
        const prev = blocks[blocks.length - 1];
        if (prev !== undefined && prev.endsWith(':')) blocks[blocks.length - 1] = `${prev}\n\n${b}`;
        else blocks.push(b);
    }
    if (!keepTogetherFrom) return blocks;
    const marker = keepTogetherFrom.toLowerCase();
    const idx = blocks.findIndex(b => b.toLowerCase().includes(marker));
    if (idx === -1 || idx === blocks.length - 1) return blocks;
    return [...blocks.slice(0, idx), blocks.slice(idx).join('\n\n')];
}

export function toWhatsAppFormat(text: string): string {
    return text
        .replace(/\*\*(.+?)\*\*/g, '*$1*')
        .replace(/__(.+?)__/g, '_$1_')
        .replace(/^#{1,6}\s+(.+)$/gm, '*$1*')
        .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '$1: $2');
}

/**
 * Responder em áudio ou texto. Áudio só quando a cliente mandou áudio nesta mensagem
 * (antes, um áudio dela deixava a conversa inteira em áudio). O resumo do pedido e a
 * confirmação vão sempre em texto: ela precisa ler e conferir endereço e valor.
 */
export function shouldReplyWithAudio(o: {
    audioEnabled: boolean | null | undefined;
    customerSentAudio: boolean;
    isOrderSummary: boolean;
    orderJustRegistered: boolean;
}): boolean {
    if (!o.audioEnabled || !o.customerSentAudio) return false;
    return !o.isOrderSummary && !o.orderJustRegistered;
}

/**
 * Chave para comparar telefones do Brasil vindos de lugares diferentes: a Meta às vezes
 * manda o celular sem o 9 da frente (55 31 8xxx-xxxx) e o cadastro tem com o 9.
 * Fica DDI + DDD + 8 últimos dígitos. Fora do Brasil, só os dígitos.
 */
export function phoneKey(phone: string | null | undefined): string | null {
    let d = (phone || '').split('@')[0].replace(/\D/g, '');
    if (d.length === 10 || d.length === 11) d = `55${d}`;
    if (d.length < 8) return null;
    if (d.startsWith('55') && (d.length === 12 || d.length === 13)) return `55${d.slice(2, 4)}${d.slice(-8)}`;
    return d;
}

/**
 * Janela de atendimento da Meta: mensagem livre (sem modelo aprovado) só até 24 h depois
 * da última mensagem da pessoa. Usa 23 h 30 de margem para não bater no limite.
 */
export function isWithinServiceWindow(lastInboundAt: string | Date | null | undefined, now: Date = new Date(), hours = 23.5): boolean {
    if (!lastInboundAt) return false;
    const t = new Date(lastInboundAt).getTime();
    if (Number.isNaN(t)) return false;
    return now.getTime() - t < hours * 3600 * 1000 && t <= now.getTime() + 60_000;
}

/**
 * Texto para variável de modelo da Meta: uma linha só (a Meta recusa quebra de linha,
 * tab e mais de 4 espaços seguidos) e no máximo `max` caracteres.
 */
export function toTemplateParam(text: string, max = 900): string {
    const one = (text || '').replace(/\*/g, '').replace(/[\r\n\t]+/g, ' | ').replace(/\s{2,}/g, ' ').replace(/(\s\|\s)+/g, ' | ').trim();
    return one.length > max ? `${one.slice(0, max - 1)}…` : one;
}
