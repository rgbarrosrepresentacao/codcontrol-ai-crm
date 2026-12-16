/**
 * Quando sai cada lembrete do follow-up (funções puras, testáveis).
 *
 * Régua (só mensagens grátis, dentro das 24 h da cliente):
 * - Toque 1: `delay_minutes` depois da NOSSA última mensagem (a IA respondeu e a cliente sumiu).
 * - Toque 2: ~20 h depois da ÚLTIMA MENSAGEM DA CLIENTE, antes de a janela de 24 h fechar.
 *   Se esse horário cair fora do horário permitido (ex.: de madrugada), sai no último
 *   horário permitido antes, ou no primeiro depois, desde que ainda caiba na janela.
 * - Toque 3 em diante (só faz sentido no número por QR Code/Evolution): 24 h depois do anterior.
 *
 * Horário de Brasília = UTC-3 fixo (sem horário de verão desde 2019).
 */

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const SP_OFFSET = 3 * HOUR;

/** Depois de quantas horas da mensagem da cliente sai o toque 2. */
export const SECOND_TOUCH_AFTER_HOURS = 20;
/** Margem de segurança: a janela da Meta é 24 h; não mandamos depois de 23 h. */
export const WINDOW_SAFE_HOURS = 23;
/** Espaço mínimo entre dois toques. */
export const MIN_GAP_BETWEEN_TOUCHES = 2 * HOUR;
/** Folga para o lembrete sair antes do fim do horário permitido (o robô roda a cada 5 min). */
const END_MARGIN = 30 * MIN;

/** "08:00" → 480 */
export function hhmmToMinutes(hhmm: string): number {
    const [h, m] = hhmm.slice(0, 5).split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
}

/** Meia-noite (Brasília) do dia de `t`, em milissegundos UTC. */
function spMidnight(t: number): number {
    return Math.floor((t - SP_OFFSET) / DAY) * DAY + SP_OFFSET;
}

/** Minuto do dia em Brasília (0–1439). */
export function spMinuteOfDay(t: number): number {
    return Math.floor((t - spMidnight(t)) / MIN);
}

export function insideAllowedHours(t: number, start: string, end: string): boolean {
    const m = spMinuteOfDay(t);
    return m >= hhmmToMinutes(start) && m <= hhmmToMinutes(end);
}

/** A janela de 24 h da Meta ainda está aberta (com margem)? */
export function insideMetaWindow(now: number, clientLastAt: number): boolean {
    return now - clientLastAt < WINDOW_SAFE_HOURS * HOUR;
}

/** Quando sai o toque 2. */
export function secondTouchDueAt(clientLastAt: number, prevTouchAt: number, start: string, end: string): number {
    const target = clientLastAt + SECOND_TOUCH_AFTER_HOURS * HOUR;
    const deadline = clientLastAt + WINDOW_SAFE_HOURS * HOUR;
    const startMin = hhmmToMinutes(start);
    const endMin = hhmmToMinutes(end);
    let due: number;

    if (insideAllowedHours(target, start, end)) {
        due = target;
    } else {
        const day = spMidnight(target);
        const minute = spMinuteOfDay(target);
        // Primeiro horário permitido depois do alvo (hoje cedo ou amanhã cedo).
        const nextStart = minute < startMin ? day + startMin * MIN : day + DAY + startMin * MIN;
        // Último horário permitido antes do alvo (fim de hoje ou fim de ontem).
        const prevEnd = (minute > endMin ? day + endMin * MIN : day - DAY + endMin * MIN) - END_MARGIN;
        due = nextStart <= deadline ? nextStart : prevEnd;
    }
    return Math.max(due, prevTouchAt + MIN_GAP_BETWEEN_TOUCHES);
}

export interface TouchInput {
    /** Número do toque que seria agendado agora (1, 2, 3...). */
    touchNumber: number;
    now: number;
    /** Hora da nossa última mensagem (a IA ou o lembrete anterior). */
    ourLastAt: number;
    /** Hora da última mensagem da cliente. */
    clientLastAt: number;
    /** Hora do toque anterior (para o toque 2 em diante). */
    prevTouchAt: number | null;
    delayMinutes: number;
    start: string;
    end: string;
    isMeta: boolean;
}

/** Já está na hora deste toque? Devolve o motivo de esperar/pular, ou null se pode agendar. */
export function touchWaitReason(i: TouchInput): string | null {
    if (!insideAllowedHours(i.now, i.start, i.end)) return 'Fora do horário permitido.';
    if (i.isMeta && !insideMetaWindow(i.now, i.clientLastAt)) {
        return 'Janela de 24 h da Meta fechada: o follow-up grátis acabou para esta cliente.';
    }
    let due: number;
    if (i.touchNumber <= 1) {
        due = i.ourLastAt + i.delayMinutes * MIN;
    } else if (i.touchNumber === 2) {
        due = secondTouchDueAt(i.clientLastAt, i.prevTouchAt ?? i.ourLastAt, i.start, i.end);
    } else {
        due = (i.prevTouchAt ?? i.ourLastAt) + DAY;
    }
    if (i.now < due) return `Ainda não é hora (toque ${i.touchNumber} sai às ${new Date(due).toISOString()}).`;
    if (i.isMeta && due >= i.clientLastAt + WINDOW_SAFE_HOURS * HOUR) {
        return 'O próximo toque cairia fora da janela de 24 h da Meta.';
    }
    return null;
}

/**
 * A etiqueta da cliente deixa mandar lembrete? Sem etiqueta conta como "NOVO_LEAD"
 * (cliente nova que a IA ainda não classificou), em vez de ficar sem lembrete.
 */
export function tagAllowedForFollowUp(allowed: string[] | null | undefined, tag: string | null | undefined): boolean {
    const list = allowed || [];
    if (list.length === 0) return true;
    const t = (tag || '').trim();
    return list.includes(t || 'NOVO_LEAD');
}
