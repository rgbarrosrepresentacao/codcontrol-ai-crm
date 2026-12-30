/**
 * Regras do disparo para clientes sem banco (usadas no servidor e na tela):
 * texto da mensagem, modelos da Meta que dá para usar, filtro e erros.
 */
import { firstName, oneLine } from '@/services/delivery/notice-text';

export const BROADCAST_LANGUAGE = 'pt_BR';
/** Rodapé das mensagens criadas aqui. "SAIR" já tira a pessoa de tudo (inclusive dos lembretes). */
export const BROADCAST_FOOTER = 'Responda SAIR para não receber mais.';
export const NAME_TOKEN = '{{nome}}';
export const MIN_TEXT = 20;
export const MAX_TEXT = 900;
/** Mensagens de disparo por conta a cada 24 horas (conta nova na Meta começa em 250). */
export const DAILY_CAP = 100;
/** E a cada 30 dias. */
export const MONTHLY_CAP = 1000;
export const MAX_AUDIENCE = 1000;
/** Tamanho máximo do texto de uma lista própria. */
export const LIST_MAX_CHARS = 100_000;
/** A mesma pessoa recebe no máximo um disparo nesse intervalo. */
export const REPEAT_DAYS = 7;
/** Referência por mensagem de propaganda no Brasil (tabela da Meta, outubro de 2026), em reais. */
export const PRICE_PER_MESSAGE = 0.32;

/* ─── Texto ─────────────────────────────────────────────────────────────── */

/** Arruma espaços e linhas: a Meta recusa tabulação e várias linhas em branco. */
export function normalizeText(raw: string): string {
    return String(raw || '')
        .replace(/\r\n?/g, '\n')
        .replace(/\t/g, ' ')
        .replace(/\{\{\s*nome\s*\}\}/gi, NAME_TOKEN)
        .split('\n').map(line => line.replace(/ {2,}/g, ' ').trimEnd()).join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

const HAS_WORD = /\p{L}{2,}/u;

/** O que impede a mensagem de ir para a Meta, ou null. */
export function textProblem(raw: string): string | null {
    const t = normalizeText(raw);
    if (t.length < MIN_TEXT) return `Escreva a mensagem (pelo menos ${MIN_TEXT} letras).`;
    if (t.length > MAX_TEXT) return `Mensagem grande demais (máximo ${MAX_TEXT} letras).`;
    const parts = t.split(NAME_TOKEN);
    if (parts.length > 2) return 'Use {{nome}} só uma vez.';
    if (/\{\{|\}\}/.test(parts.join(''))) return 'Entre chaves só dá para usar {{nome}}.';
    if (parts.length === 2 && !(HAS_WORD.test(parts[0]) && HAS_WORD.test(parts[1]))) {
        return 'A Meta não aceita o {{nome}} no começo nem no fim. Escreva antes e depois, como "Oi {{nome}}, tudo bem?".';
    }
    return null;
}

/** Corpo no formato da Meta ({{1}} no lugar do nome). */
export function toMetaBody(raw: string): { body: string; hasName: boolean } {
    const t = normalizeText(raw);
    return { body: t.replace(NAME_TOKEN, '{{1}}'), hasName: t.includes(NAME_TOKEN) };
}

export const hasNameVar = (body: string): boolean => /\{\{\s*1\s*\}\}/.test(body);

/** O que entra no {{1}} (nunca vazio: a Meta recusa). */
export const nameParam = (name: string | null | undefined): string => oneLine(firstName(name), 40) || 'cliente';

/** Texto como a pessoa vê (é o que fica gravado na conversa). */
export function fillBroadcast(body: string, name: string | null | undefined, footer?: string | null): string {
    const text = body.replace(/\{\{\s*1\s*\}\}/g, nameParam(name));
    return footer ? `${text}\n\n${footer}` : text;
}

export const newTemplateName = (now: Date = new Date()): string =>
    `oferta_${now.toISOString().slice(0, 10).replace(/-/g, '')}_${Math.random().toString(36).slice(2, 6).padEnd(4, '0')}`;

/* ─── Modelos que dá para usar ──────────────────────────────────────────── */

export interface TemplatePart { type?: string; format?: string; text?: string; buttons?: { type?: string; url?: string }[] }

/** Este CRM só sabe preencher o primeiro nome. Devolve por que não dá para usar, ou null. */
export function templateProblem(body: string | null, parts: TemplatePart[] | undefined): string | null {
    if (!body) return 'Sem texto.';
    const vars = body.match(/\{\{[^}]*\}\}/g) || [];
    if (vars.length > 1 || (vars.length === 1 && !hasNameVar(vars[0]))) return 'Tem campos que ainda não dá para preencher aqui.';
    for (const part of parts || []) {
        const type = (part.type || '').toUpperCase();
        if (type === 'HEADER' && (part.format || '').toUpperCase() !== 'TEXT') return 'Tem foto, vídeo ou arquivo: ainda não dá para usar aqui.';
        if (type === 'HEADER' && /\{\{/.test(part.text || '')) return 'Tem campo no título: ainda não dá para usar aqui.';
        if (type === 'BUTTONS' && (part.buttons || []).some(b => /\{\{/.test(b.url || '') || !['QUICK_REPLY', 'URL', 'PHONE_NUMBER'].includes((b.type || '').toUpperCase()))) {
            return 'Tem um botão que ainda não dá para usar aqui.';
        }
        if (!['HEADER', 'BODY', 'FOOTER', 'BUTTONS'].includes(type)) return 'Formato especial: ainda não dá para usar aqui.';
    }
    return null;
}

export const footerOf = (parts: TemplatePart[] | undefined): string | null =>
    (parts || []).find(p => (p.type || '').toUpperCase() === 'FOOTER')?.text || null;

/* ─── Filtro de quem recebe (a lista é montada no servidor: broadcast-audience.ts) ── */

export const WHO = ['todos', 'compraram', 'nao_compraram', 'etapa'] as const;
export type Who = typeof WHO[number];
/** 0 = qualquer época. */
export const DAYS_OPTIONS = [30, 90, 180, 0] as const;
/** No filtro de produto: quem não tem produto identificado. */
export const NO_PRODUCT = 'sem';
export interface Audience {
    /** 'lista' = números colados pelo dono; sem isso, quem já conversou (CRM). */
    source?: 'crm' | 'lista';
    who: Who;
    stage: string | null;
    days: number;
    /** Id da campanha do produto que a pessoa procurou, NO_PRODUCT ou null (todos). */
    product?: string | null;
    list?: string | null;
}
export interface Excluded {
    saiu: number; atendimento: number; pedido: number; recente: number; semNumero: number;
    bloqueado: number; invalido: number; repetido: number;
}
export const noExcluded = (): Excluded => ({ saiu: 0, atendimento: 0, pedido: 0, recente: 0, semNumero: 0, bloqueado: 0, invalido: 0, repetido: 0 });

/* ─── Erros da Meta ─────────────────────────────────────────────────────── */

export type ErrorAction = 'retry' | 'skip' | 'fail' | 'pause';

const META_ERRORS: Record<number, [ErrorAction, string]> = {
    131049: ['skip', 'A Meta segurou a propaganda para essa pessoa (limite dela).'],
    131050: ['skip', 'Essa pessoa pediu à Meta para não receber ofertas.'],
    130472: ['skip', 'A Meta não entregou para essa pessoa (teste da própria Meta).'],
    131026: ['fail', 'Não deu para entregar (sem WhatsApp ou versão antiga).'],
    4: ['retry', 'A Meta pediu para ir mais devagar.'],
    80007: ['retry', 'A Meta pediu para ir mais devagar.'],
    130429: ['retry', 'A Meta pediu para ir mais devagar.'],
    131056: ['retry', 'A Meta pediu para ir mais devagar.'],
    131048: ['pause', 'A Meta limitou o seu número (bloqueios ou denúncias). Veja a qualidade no Gerenciador do WhatsApp.'],
    131031: ['pause', 'A Meta restringiu a sua conta do WhatsApp.'],
    368: ['pause', 'A Meta bloqueou a conta por um tempo (regras do WhatsApp).'],
    131042: ['pause', 'Problema no pagamento da Meta. Confira o cartão no Gerenciador do WhatsApp.'],
    190: ['pause', 'A ligação com a Meta venceu. Conecte o número oficial de novo.'],
};

/** O que fazer quando um envio falha. */
export function metaErrorAction(code: number | undefined, message: string | undefined): { action: ErrorAction; detail: string } {
    const known = code ? META_ERRORS[code] : undefined;
    if (known) return { action: known[0], detail: known[1] };
    if (code && code >= 132000 && code < 133000) return { action: 'pause', detail: 'A Meta recusou a mensagem (não aprovada, pausada ou com erro).' };
    return { action: 'fail', detail: `Não saiu: ${message || 'erro desconhecido'}`.slice(0, 200) };
}
