/**
 * Avisos de entrega: o que fazer quando a Logzz avisa algo, e se um aviso
 * da fila ainda vale na hora de sair. Funções puras, para testar sem banco.
 */
import { mapLogzzStatus, norm } from '@/services/logzz/webhook-parse';
import { NOTICE_KINDS, SEND_START_HOUR, addDays, formatDateBr, nextSendTime, spAt, type NoticeKind } from './notice-text';

/** Em que pé está a entrega, pela situação que a Logzz escreveu. */
export type DeliveryStage = 'agendado' | 'a_reagendar' | 'em_andamento' | 'frustrado' | 'entregue' | 'cancelado' | 'outro';

export function deliveryStage(raw: unknown): DeliveryStage {
    const s = norm(raw);
    if (!s) return 'outro';
    // "A reagendar" = a entrega não aconteceu e precisa de outra data.
    if (/\ba reagendar\b/.test(s)) return 'a_reagendar';
    const mapped = mapLogzzStatus(s);
    if (mapped === 'frustrado' || mapped === 'cancelado' || mapped === 'entregue') return mapped;
    if (/\b(agendado|reagendado)\b/.test(s)) return 'agendado';
    if (mapped === 'lancado') return 'em_andamento';
    return 'outro';
}

const FAILED: DeliveryStage[] = ['frustrado', 'a_reagendar'];
export const isFailedStage = (stage: DeliveryStage) => FAILED.includes(stage);

export type NoticeSwitches = Record<NoticeKind, boolean>;

export interface EventPlanInput {
    raw: string | null;
    /** Situação da Logzz que o pedido tinha antes deste aviso. */
    prevRaw: string | null;
    /** Situação do pedido no CRM depois deste aviso. */
    orderStatus: string;
    /** Data da entrega (a do aviso ou, se não veio, a que o pedido já tinha). */
    deliveryDate: string | null;
    today: string;
    now: Date;
    on: NoticeSwitches;
}

export interface PlannedNotice { kind: NoticeKind; ref: string; scheduledFor: Date }
/** Avisos da fila que deixam de valer. keepRef: os desta data continuam valendo. */
export interface DropRule { kinds: NoticeKind[]; keepRef: string | null; reason: string }
export interface EventPlan {
    queue: PlannedNotice[];
    drops: DropRule[];
    /** A entrega acabou de dar errado agora (para avisar o dono uma vez só). */
    newFailure: boolean;
}

/** Quando a Logzz avisa algo: quais mensagens entram na fila e quais saem dela. */
export function planOnEvent(i: EventPlanInput): EventPlan {
    const stage = deliveryStage(i.raw);
    const plan: EventPlan = { queue: [], drops: [], newFailure: false };

    if (i.orderStatus === 'entregue' || i.orderStatus === 'cancelado' || stage === 'entregue' || stage === 'cancelado') {
        const delivered = i.orderStatus === 'entregue' || stage === 'entregue';
        plan.drops.push({ kinds: NOTICE_KINDS, keepRef: null, reason: delivered ? 'O pedido foi entregue.' : 'O pedido foi cancelado.' });
        return plan;
    }

    if (isFailedStage(stage)) {
        plan.drops.push({ kinds: ['agendado', 'dia_entrega'], keepRef: null, reason: 'A entrega não deu certo.' });
        plan.newFailure = !isFailedStage(deliveryStage(i.prevRaw));
        if (i.on.nao_entregue) plan.queue.push({ kind: 'nao_entregue', ref: i.deliveryDate || '', scheduledFor: nextSendTime(i.now) });
        return plan;
    }

    if (stage !== 'agendado' && stage !== 'em_andamento') return plan;
    // A entrega andou: o aviso de "não conseguiu entregar" que estava esperando não vale mais.
    plan.drops.push({ kinds: ['nao_entregue'], keepRef: null, reason: 'O pedido já foi remarcado.' });
    if (!i.deliveryDate) return plan;
    // Data nova: os avisos da data antiga não valem mais.
    plan.drops.push({ kinds: ['agendado', 'dia_entrega'], keepRef: i.deliveryDate, reason: `A entrega mudou para ${formatDateBr(i.deliveryDate)}.` });
    if (i.deliveryDate < i.today) return plan;

    // Entrega hoje com o aviso do dia ligado: vai só o aviso do dia.
    if (stage === 'agendado' && i.on.agendado && !(i.deliveryDate === i.today && i.on.dia_entrega)) {
        plan.queue.push({ kind: 'agendado', ref: i.deliveryDate, scheduledFor: nextSendTime(i.now) });
    }
    if (i.on.dia_entrega) {
        const at8 = spAt(i.deliveryDate, SEND_START_HOUR);
        plan.queue.push({ kind: 'dia_entrega', ref: i.deliveryDate, scheduledFor: at8 > i.now ? at8 : nextSendTime(i.now) });
    }
    return plan;
}

/** Aviso parado na fila por mais tempo que isso não sai mais. */
export const MAX_LATE_MS = 48 * 3_600_000;

export interface SendCheckInput {
    kind: NoticeKind;
    ref: string;
    scheduledFor: Date;
    now: Date;
    today: string;
    orderStatus: string;
    orderDeliveryDate: string | null;
    /** Última situação da Logzz guardada no pedido. */
    orderRaw: string | null;
    contactTag: string | null;
    hasJid: boolean;
    /** Este pedido já recebeu um aviso hoje? */
    sentTodayForOrder: boolean;
    on: NoticeSwitches;
}

export type SendCheck =
    | { action: 'send' }
    | { action: 'skip'; reason: string }
    | { action: 'later'; until: Date; reason: string };

const skip = (reason: string): SendCheck => ({ action: 'skip', reason });

/** Para onde vai o aviso: a conversa do WhatsApp; no Direct (sem número), o WhatsApp informado no pedido. */
export function noticeJid(whatsappId: string | null | undefined, orderPhone: string | null | undefined): string | null {
    if (!whatsappId) return null;
    if (!whatsappId.endsWith('@instagram')) return whatsappId;
    const d = (orderPhone || '').replace(/\D/g, '');
    if (d.length === 10 || d.length === 11) return `55${d}@s.whatsapp.net`;
    return d.length >= 12 ? `${d}@s.whatsapp.net` : null;
}

/** Na hora de sair: o aviso ainda vale? */
export function checkBeforeSend(i: SendCheckInput): SendCheck {
    if (!i.on[i.kind]) return skip('Este aviso foi desligado.');
    if (!i.hasJid) return skip('O pedido não tem conversa no CRM.');
    if (i.contactTag === 'OPT_OUT') return skip('A cliente pediu para não receber mensagens.');
    if (i.orderStatus === 'entregue') return skip('O pedido já foi entregue.');
    if (i.orderStatus === 'cancelado') return skip('O pedido foi cancelado.');
    if (i.now.getTime() - i.scheduledFor.getTime() > MAX_LATE_MS) return skip('O aviso ficou parado mais de 2 dias.');

    const stage = deliveryStage(i.orderRaw);
    if (i.kind === 'nao_entregue') {
        if (i.orderStatus !== 'frustrado' && !isFailedStage(stage)) return skip('O pedido já foi remarcado.');
        // Urgente: pode sair no mesmo dia de outro aviso.
        return { action: 'send' };
    }

    if (i.orderStatus === 'frustrado' || isFailedStage(stage)) return skip('A entrega não deu certo.');
    if (i.orderDeliveryDate !== i.ref) return skip('A data da entrega mudou.');
    if (i.ref < i.today) return skip('Já passou o dia da entrega.');
    if (i.kind === 'dia_entrega' && i.ref > i.today) {
        return { action: 'later', until: spAt(i.ref, SEND_START_HOUR), reason: 'Ainda não é o dia da entrega.' };
    }
    if (i.kind === 'agendado' && i.ref === i.today && i.on.dia_entrega) return skip('A entrega é hoje: vai o aviso do dia.');
    if (i.sentTodayForOrder) {
        if (i.kind === 'dia_entrega') return skip('A cliente já recebeu um aviso hoje.');
        return { action: 'later', until: spAt(addDays(i.today, 1), SEND_START_HOUR), reason: 'A cliente já recebeu um aviso hoje; vai amanhã.' };
    }
    return { action: 'send' };
}
