/**
 * Quem recebe o disparo (só no servidor: usa as regras de telefone do WhatsApp).
 */
import { phoneKey, toWhatsAppJid } from '@/services/whatsapp/rules';
import { stageOf, type CrmStage } from '@/lib/crm-stages';
import { MAX_AUDIENCE, NO_PRODUCT, REPEAT_DAYS, noExcluded, type Audience } from './broadcast-text';
import type { ListEntry } from './broadcast-list';

const DAY = 86_400_000;

export interface AudienceRow {
    contact_id: string;
    whatsapp_id: string | null;
    phone: string | null;
    name: string | null;
    ai_tag: string | null;
    crm_stage: string | null;
    last_inbound: string;
    bought: boolean;
    open_order: boolean;
    last_broadcast: string | null;
    /** Produto (campanha) que a pessoa procurou. */
    campaign_id?: string | null;
}

/** Quem vai receber: um contato do CRM, ou um número da lista que ainda não é contato. */
export interface Target { contact_id: string | null; phone: string | null; name: string | null }

const BUYER_TAGS = ['COMPRADOR', 'PEDIDO_FECHADO'];
const HUMAN_TAGS = ['HUMANO', 'ATENCAO'];

/** Endereço de WhatsApp; null para Instagram e para quem não tem número de verdade. */
export function recipientJid(whatsappId: string | null | undefined, phone: string | null | undefined): string | null {
    if (whatsappId?.endsWith('@s.whatsapp.net')) return whatsappId;
    if (whatsappId?.endsWith('@instagram')) return null;
    const digits = (phone || '').replace(/\D/g, '');
    return digits.length >= 10 && digits.length <= 13 ? toWhatsAppJid(digits) : null;
}

/** Número usado para conferir a lista "Não contatar". */
export const blockKey = (row: Pick<AudienceRow, 'phone' | 'whatsapp_id'>): string => row.phone || (row.whatsapp_id || '').split('@')[0];

const latest = (a: string | null, b: string | null): string | null => (!a || (b && Date.parse(b) > Date.parse(a)) ? b : a);

/**
 * A mesma pessoa pode ter dois cadastros (número com e sem o 9): junta os dois, para
 * ninguém receber em dobro. O que vale para um (pediu para sair, comprou, pedido aberto)
 * vale para o outro. Recebe a lista já com os mais recentes primeiro.
 */
function mergeSamePerson(rows: AudienceRow[]): AudienceRow[] {
    const people = new Map<string, AudienceRow[]>();
    for (const r of rows) {
        const key = phoneKey(blockKey(r)) || r.contact_id;
        people.set(key, [...(people.get(key) || []), r]);
    }
    return [...people.values()].map(same => {
        if (same.length === 1) return same[0];
        const main = same.find(r => recipientJid(r.whatsapp_id, r.phone)) || same[0];
        const tag = (tags: string[]) => same.find(r => tags.includes(r.ai_tag || ''))?.ai_tag;
        return {
            ...main,
            ai_tag: tag(['OPT_OUT']) || tag(HUMAN_TAGS) || main.ai_tag,
            last_inbound: same[0].last_inbound,
            bought: same.some(r => r.bought || BUYER_TAGS.includes(r.ai_tag || '')),
            open_order: same.some(r => r.open_order),
            last_broadcast: same.reduce<string | null>((max, r) => latest(max, r.last_broadcast), null),
            campaign_id: same.find(r => r.campaign_id)?.campaign_id || null,
        };
    });
}

/**
 * Aplica o filtro escolhido e depois tira quem nunca deve receber.
 * `ids` sai na ordem de quem falou mais recentemente, até MAX_AUDIENCE.
 */
export function selectAudience(rows: AudienceRow[], filter: Audience, stages: CrmStage[], blocked: Set<string>, now: Date = new Date(), mine: Set<string> = new Set()) {
    const excluded = noExcluded();
    const since = filter.days > 0 ? now.getTime() - filter.days * DAY : 0;
    const chosen: string[] = [];
    const ordered = [...rows].sort((a, b) => Date.parse(b.last_inbound) - Date.parse(a.last_inbound));
    for (const r of mergeSamePerson(ordered)) {
        if (Date.parse(r.last_inbound) < since) continue;
        const bought = r.bought || BUYER_TAGS.includes(r.ai_tag || '');
        if (filter.who === 'compraram' && !bought) continue;
        if (filter.who === 'nao_compraram' && bought) continue;
        if (filter.who === 'etapa' && stageOf(r, stages) !== filter.stage) continue;
        if (filter.product === NO_PRODUCT ? r.campaign_id : filter.product && r.campaign_id !== filter.product) continue;

        if (mine.has(phoneKey(blockKey(r)) || '')) excluded.bloqueado++;
        else if (r.ai_tag === 'OPT_OUT' || blocked.has(blockKey(r))) excluded.saiu++;
        else if (HUMAN_TAGS.includes(r.ai_tag || '')) excluded.atendimento++;
        else if (r.open_order) excluded.pedido++;
        else if (r.last_broadcast && now.getTime() - Date.parse(r.last_broadcast) < REPEAT_DAYS * DAY) excluded.recente++;
        else if (!recipientJid(r.whatsapp_id, r.phone)) excluded.semNumero++;
        else chosen.push(r.contact_id);
    }
    return { ids: chosen.slice(0, MAX_AUDIENCE), eligible: chosen.length, excluded };
}

export interface KnownContact { contact_id: string; whatsapp_id: string | null; phone: string | null; ai_tag: string | null }

export interface ListSets {
    /** Códigos (phoneKey) dos números que o dono bloqueou. */
    mine: Set<string>;
    /** Números que pediram para sair (lista "Não contatar"). */
    optedOut: Set<string>;
    openOrders: Set<string>;
    recent: Set<string>;
}

/** Lista própria: tira os mesmos que o filtro do CRM tira; quem já é contato vai pelo cadastro. */
export function selectFromList(list: ListEntry[], known: Map<string, KnownContact[]>, sets: ListSets) {
    const excluded = noExcluded();
    const targets: Target[] = [];
    for (const e of list) {
        const same = known.get(e.key) || [];
        const tags = same.map(c => c.ai_tag || '');
        if (sets.mine.has(e.key)) excluded.bloqueado++;
        else if (tags.includes('OPT_OUT') || sets.optedOut.has(e.phone)) excluded.saiu++;
        else if (tags.some(t => HUMAN_TAGS.includes(t))) excluded.atendimento++;
        else if (same.some(c => sets.openOrders.has(c.contact_id))) excluded.pedido++;
        else if (same.some(c => sets.recent.has(c.contact_id))) excluded.recente++;
        else {
            const contact = same.find(c => recipientJid(c.whatsapp_id, c.phone));
            targets.push({ contact_id: contact?.contact_id || null, phone: contact ? null : e.phone, name: e.name });
        }
    }
    return { targets, excluded };
}
