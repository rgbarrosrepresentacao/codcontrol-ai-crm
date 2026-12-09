/**
 * Avisos de entrega (número de suporte): textos, nomes e horários.
 * Funções puras, para testar sem banco.
 */

export type NoticeKind = 'agendado' | 'dia_entrega' | 'nao_entregue';
export const NOTICE_KINDS: NoticeKind[] = ['agendado', 'dia_entrega', 'nao_entregue'];

export const NOTICE_LABEL: Record<NoticeKind, string> = {
    agendado: 'Pedido agendado',
    dia_entrega: 'Dia da entrega',
    nao_entregue: 'Não conseguiu entregar',
};

export const NOTICE_WHEN: Record<NoticeKind, string> = {
    agendado: 'Quando a Logzz agenda ou remarca a entrega.',
    dia_entrega: 'No dia da entrega, às 8h da manhã.',
    nao_entregue: 'Quando a Logzz avisa que não conseguiu entregar.',
};

/** Palavras que o dono pode usar nos textos. */
export const NOTICE_PLACEHOLDERS = ['{saudacao}', '{nome}', '{produto}', '{valor}', '{dia}', '{data}', '{empresa}'];
export const MAX_NOTICE_TEXT = 700;

export const DEFAULT_TEXTS: Record<NoticeKind, string> = {
    agendado: '{saudacao}, {nome}! Aqui é do suporte da {empresa}. 😊 Seu pedido de {produto} foi agendado para {dia}, {data}. O pagamento é na entrega: {valor}. Vai ter alguém no endereço para receber?',
    dia_entrega: '{saudacao}, {nome}! Aqui é do suporte da {empresa}. Hoje é o dia da entrega do seu {produto}. 📦 Deixe {valor} separado para pagar na entrega. Se tiver algum imprevisto, me avise por aqui.',
    nao_entregue: '{saudacao}, {nome}! Aqui é do suporte da {empresa}. O entregador não conseguiu entregar o seu {produto}. 😕 Você ainda quer receber? Me fala o melhor dia que a gente remarca para você.',
};

export const SEND_START_HOUR = 8;
export const SEND_END_HOUR = 21;
const TZ = 'America/Sao_Paulo';

/** Primeiro nome, sem número de telefone no lugar do nome. */
export function firstName(name: string | null | undefined): string {
    const first = String(name || '').trim().split(/\s+/)[0] || '';
    if (!first || /\d/.test(first)) return '';
    return first.charAt(0).toUpperCase() + first.slice(1).toLowerCase();
}

function validDay(day: string | null | undefined): string | null {
    return day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
}

/** "2026-12-10" → "10/12". */
export function formatDateBr(day: string | null | undefined): string {
    const d = validDay(day);
    return d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : '';
}

/** "2026-12-10" → "quinta-feira". */
export function weekdayPt(day: string | null | undefined): string {
    const d = validDay(day);
    if (!d) return '';
    return new Date(`${d}T12:00:00-03:00`).toLocaleDateString('pt-BR', { weekday: 'long', timeZone: TZ });
}

/** Hora (0-23) em São Paulo. */
export function spHour(now: Date = new Date()): number {
    return Number(now.toLocaleString('en-US', { hour: 'numeric', hour12: false, timeZone: TZ })) % 24;
}

/** Dia (AAAA-MM-DD) em São Paulo. */
export function spToday(now: Date = new Date()): string {
    return now.toLocaleDateString('en-CA', { timeZone: TZ });
}

/** "2026-12-10" + 1 → "2026-12-11". */
export function addDays(day: string, n: number): string {
    return new Date(new Date(`${day}T12:00:00Z`).getTime() + n * 86_400_000).toISOString().slice(0, 10);
}

/** Um horário (hora cheia) de um dia de São Paulo. SP é UTC-3 o ano todo. */
export function spAt(day: string, hour: number): Date {
    return new Date(`${day}T${String(hour).padStart(2, '0')}:00:00-03:00`);
}

/** "Bom dia", "Boa tarde" ou "Boa noite", pelo horário de São Paulo. */
export function greeting(now: Date = new Date()): string {
    const h = spHour(now);
    if (h >= 5 && h < 12) return 'Bom dia';
    if (h >= 12 && h < 18) return 'Boa tarde';
    return 'Boa noite';
}

export interface NoticeVars {
    saudacao?: string | null;
    nome?: string | null;
    produto?: string | null;
    valor?: string | null;
    dia?: string | null;
    data?: string | null;
    empresa?: string | null;
}

/** Troca as palavras {nome}, {produto}... e arruma o que ficou sem valor ("Oi, !" → "Oi!"). */
export function renderNotice(template: string, vars: NoticeVars): string {
    const fill: Record<string, string> = {
        '{saudacao}': (vars.saudacao || '').trim() || 'Oi',
        '{nome}': (vars.nome || '').trim(),
        '{produto}': (vars.produto || '').trim() || 'pedido',
        '{valor}': (vars.valor || '').trim() || 'o valor combinado',
        '{dia}': (vars.dia || '').trim(),
        '{data}': (vars.data || '').trim(),
        '{empresa}': (vars.empresa || '').trim() || 'loja',
    };
    let text = template;
    for (const [key, value] of Object.entries(fill)) text = text.split(key).join(value);
    return text
        .replace(/[ \t]+,/g, ',')
        .replace(/,(\s*,)+/g, ',')
        .replace(/,\s*([!?.])/g, '$1')
        .replace(/[ \t]{2,}/g, ' ')
        .trim();
}

/** Pode mandar mensagem agora? Só entre 8h e 21h de São Paulo. */
export function isSendHour(now: Date = new Date()): boolean {
    const h = spHour(now);
    return h >= SEND_START_HOUR && h < SEND_END_HOUR;
}

/** Agora, se estiver no horário; senão, às 8h (de hoje, se ainda é madrugada; de amanhã, se já passou das 21h). */
export function nextSendTime(now: Date = new Date()): Date {
    if (isSendHour(now)) return now;
    const day = spHour(now) >= SEND_END_HOUR ? addDays(spToday(now), 1) : spToday(now);
    return spAt(day, SEND_START_HOUR);
}
