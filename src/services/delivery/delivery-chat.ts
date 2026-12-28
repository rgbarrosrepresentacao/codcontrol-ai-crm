/**
 * Camila e os pedidos que já foram para a entrega (Logzz). A cliente que tem
 * pedido a caminho e escreve no número oficial é atendida pela Camila, que
 * recebe os dados da entrega (produto, valor, dia e situação). Depois da
 * resposta:
 * - remarcar, não estar em casa, mudar o endereço ou pagar de outro jeito →
 *   o dono recebe um aviso no WhatsApp (a Camila continua atendendo);
 * - cancelar ou reclamar → o dono é chamado e a IA pausa nesta conversa;
 * - comprar outro produto → a Camila vende normalmente.
 * Quem decide é a Camila (marcadores no fim da resposta, que a cliente não
 * vê) e, por segurança, também as palavras da cliente.
 */
import { formatBRL } from '@/services/whatsapp/product-sheet';
import { NotificationService, type AlertChannel } from '@/services/whatsapp/notifications';
import { notifyUser } from '@/services/push/push';
import { handoffPush } from '@/services/push/push-content';
import { foldText } from '@/services/logistics/coverage';
import { formatDateBr, weekdayPt } from './notice-text';
import { deliveryStage } from './plan';

type Db = ReturnType<typeof import('@/lib/supabase-admin').getSupabaseAdmin>;

export interface DeliveryOrder {
    id: string;
    status: string;
    product_name: string | null;
    variation: string | null;
    quantity: number | null;
    total_price: number | string | null;
    delivery_date: string | null;
    logzz_status: string | null;
    created_at: string;
    /** 'entrega' (Logzz/pago na entrega), 'link' ou 'livre' (do jeito do dono). */
    sale_type?: string | null;
}

/** Pedido conta como "na entrega" por até 20 dias depois de feito. */
export const DELIVERY_ORDER_DAYS = 20;
const ORDER_COLS = 'id, status, product_name, variation, quantity, total_price, delivery_date, logzz_status, created_at, sale_type';

/** Pedido desta cliente que já foi para a entrega (o mais novo), ou null. Nunca lança erro. */
export async function findDeliveryOrder(db: Db, userId: string, contactId: string, now: Date = new Date()): Promise<DeliveryOrder | null> {
    try {
        const since = new Date(now.getTime() - DELIVERY_ORDER_DAYS * 86_400_000).toISOString();
        const { data, error } = await db.from('orders').select(ORDER_COLS)
            .eq('user_id', userId).eq('contact_id', contactId).in('status', ['lancado', 'frustrado'])
            .gte('created_at', since).order('created_at', { ascending: false }).limit(1).maybeSingle();
        if (error) {
            console.error('[DELIVERY_CHAT] Não consegui procurar o pedido na entrega:', error.message);
            return null;
        }
        return (data as DeliveryOrder | null) ?? null;
    } catch (err) {
        console.error('[DELIVERY_CHAT] Erro ao procurar o pedido na entrega:', err instanceof Error ? err.message : err);
        return null;
    }
}

function situation(o: DeliveryOrder): string {
    const stage = deliveryStage(o.logzz_status);
    if (o.status === 'frustrado' || stage === 'frustrado' || stage === 'a_reagendar') return 'a entrega não deu certo e precisa de um novo dia';
    if (stage === 'agendado') return 'entrega agendada';
    return 'pedido enviado para a entrega';
}

/** O que a Camila precisa saber quando a cliente tem pedido na entrega. */
export function deliveryChatContext(o: DeliveryOrder): string {
    const product = `${o.product_name || 'Produto'}${o.variation ? ` — ${o.variation}` : ''}${o.quantity && o.quantity > 1 ? ` (${o.quantity} unidades)` : ''}`;
    const valor = formatBRL(o.total_price);
    const day = o.delivery_date ? `${weekdayPt(o.delivery_date)}, ${formatDateBr(o.delivery_date)}` : null;
    return [
        '[PEDIDO NA ENTREGA] Esta cliente já comprou e o pedido dela já foi enviado para a entrega. Dados do sistema (use só isto, nunca invente):',
        `- Produto: ${product}`,
        valor ? `- Valor: ${valor}, pago na entrega` : null,
        `- Situação: ${situation(o)}${o.logzz_status ? ` (transportadora: ${o.logzz_status})` : ''}`,
        day ? `- Dia da entrega: ${day}` : '- Dia da entrega: ainda não informado pela transportadora',
        'O que fazer:',
        '- Dúvida sobre o pedido ou a entrega: responda com os dados acima. Nunca invente horário, prazo, código de rastreio ou nome de entregador. Se o dia ainda não foi informado, diga que ela recebe o aviso por aqui assim que a entrega for agendada.',
        '- Ela confirma que vai receber: agradeça e confirme o dia, bem curto.',
        '- Quer remarcar, não vai estar em casa (inclusive quando responde "não" para "vai ter alguém para receber?"), quer outra pessoa recebendo, quer mudar o endereço ou pagar de outro jeito: anote o que ela pediu (para remarcar, pergunte o melhor dia) e diga que a equipe vai ajustar e confirmar por aqui. NÃO diga que já mudou e não pergunte "posso confirmar?". Quando ela disser o que quer (por exemplo, o novo dia), termine a mensagem com [AVISAR_DONO: <o que ela pediu, curto>].',
        '- Quer cancelar ou está reclamando: diga com gentileza que vai chamar uma pessoa da equipe para cuidar disso e termine a mensagem com [CHAMAR_PESSOA: <motivo curto>].',
        '- Quer comprar outro produto ou mais unidades: atenda e venda normalmente, com um pedido novo.',
        '- Não mande o resumo deste pedido de novo nem peça os dados dele de novo.',
        '- [AVISAR_DONO: ...] e [CHAMAR_PESSOA: ...] vão só no FIM da mensagem em que ela trouxe o pedido novo (não repita nas seguintes). A cliente não vê esses marcadores.',
    ].filter(Boolean).join('\n');
}

/** Outros pedidos recentes (fora da entrega): a IA sabe a situação deles por até 30 dias. */
export const RECENT_ORDER_DAYS = 30;
const OTHER_STATUSES = ['lancar', 'entregue', 'cancelado', 'aguardando_pagamento', 'pago'];

export interface RecentOrder extends DeliveryOrder { paid_at?: string | null; raw_data?: Record<string, unknown> | null }

/** Último pedido desta cliente que não está na entrega (a lançar, entregue, cancelado, venda por link), ou null. Nunca lança erro. */
export async function findRecentOrder(db: Db, userId: string, contactId: string, now: Date = new Date()): Promise<RecentOrder | null> {
    try {
        const since = new Date(now.getTime() - RECENT_ORDER_DAYS * 86_400_000).toISOString();
        const { data, error } = await db.from('orders').select(`${ORDER_COLS}, paid_at, raw_data`)
            .eq('user_id', userId).eq('contact_id', contactId).in('status', OTHER_STATUSES)
            .gte('created_at', since).order('created_at', { ascending: false }).limit(1).maybeSingle();
        if (error) {
            console.error('[DELIVERY_CHAT] Não consegui procurar o último pedido:', error.message);
            return null;
        }
        return (data as RecentOrder | null) ?? null;
    } catch (err) {
        console.error('[DELIVERY_CHAT] Erro ao procurar o último pedido:', err instanceof Error ? err.message : err);
        return null;
    }
}

const dayBr = (iso: string | null | undefined): string | null => {
    if (!iso) return null;
    const day = iso.slice(0, 10);
    const label = formatDateBr(day);
    return label ? `${weekdayPt(day)}, ${label}` : null;
};

/** O que a IA precisa saber do último pedido da cliente quando ele não está na entrega. */
export function recentOrderContext(o: RecentOrder): string {
    const product = `${o.product_name || 'Produto'}${o.variation ? ` — ${o.variation}` : ''}${o.quantity && o.quantity > 1 ? ` (${o.quantity} unidades)` : ''}`;
    const valor = formatBRL(o.total_price);
    const feito = dayBr(new Date(o.created_at).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }));
    const lines: (string | null)[] = [
        '[ÚLTIMO PEDIDO DESTA CLIENTE] Dados do sistema (use só isto, nunca invente):',
        `- Produto: ${product}`,
        valor ? `- Valor: ${valor}` : null,
        feito ? `- Feito em: ${feito}` : null,
    ];
    // "Do meu jeito": sem transportadora, agendamento nem "paga na entrega" que o dono não escreveu.
    const ownWay = o.sale_type === 'livre';
    if (ownWay && (o.status === 'lancar' || o.status === 'lancado' || o.status === 'frustrado')) {
        lines.push(
            o.status === 'lancar'
                ? '- Situação: pedido registrado; a loja ainda vai preparar o envio.'
                : o.status === 'lancado' ? '- Situação: pedido já ENVIADO.' : '- Situação: houve um problema na entrega.',
            '- Se ela perguntar quando chega: fale só o prazo que o dono escreveu nas instruções ou na ficha. Não prometa dia, rastreio ou aviso que não esteja escrito.',
            '- Se ela quiser cancelar, mudar algo ou reclamar: diga com gentileza que vai chamar uma pessoa da equipe e termine a mensagem com [CHAMAR_PESSOA: <motivo curto>].',
        );
    } else if (o.status === 'lancar') {
        lines.push(
            '- Situação: pedido registrado; ainda vai ser enviado para a transportadora.',
            '- Se ela perguntar quando chega: use o prazo de entrega da ficha e diga que ela recebe o aviso com o dia da entrega por aqui assim que for agendado. Nunca invente o dia.',
        );
    } else if (o.status === 'entregue') {
        const day = dayBr(o.delivery_date);
        lines.push(
            `- Situação: ENTREGUE${day ? ` (${day})` : ''}.`,
            '- Se ela perguntar do pedido: diga que consta como entregue.',
            '- Se ela disser que não recebeu, ou quiser trocar, devolver ou reclamar: diga com gentileza que vai chamar uma pessoa da equipe e termine a mensagem com [CHAMAR_PESSOA: <motivo curto>].',
            '- Se quiser comprar de novo: venda normalmente, com um pedido novo.',
        );
    } else if (o.status === 'cancelado' && o.sale_type === 'link') {
        lines.push(
            '- Situação: compra pelo link NÃO concluída (o pagamento venceu ou não foi aprovado).',
            '- Se ela ainda quiser, mande o link de pagamento da ficha para ela gerar outro; não peça CEP nem endereço. Nunca invente link.',
        );
    } else if (o.status === 'cancelado') {
        lines.push(
            '- Situação: CANCELADO.',
            '- Se ela perguntar do pedido: diga que ele consta como cancelado. Se ela ainda quiser o produto, faça um pedido novo normalmente.',
            '- Se ela não entender por que foi cancelado ou reclamar: diga que vai chamar uma pessoa da equipe e termine a mensagem com [CHAMAR_PESSOA: <motivo curto>].',
        );
    } else if (o.status === 'aguardando_pagamento') {
        const link = typeof o.raw_data?.pay_link === 'string' ? o.raw_data.pay_link : null;
        lines.push(
            '- Situação: esperando o pagamento (compra pelo link). O pagamento AINDA NÃO foi confirmado.',
            link ? `- Link para pagar este pedido: ${link}` : null,
            '- Ela comprou pelo link: não peça CEP nem endereço. Se ela quiser pagar ou disser que o código venceu, mande o link deste pedido (ou o da ficha); nunca invente link.',
            '- Se ela disser que já pagou: diga que a confirmação chega sozinha em alguns minutos e que ela recebe o aviso por aqui. Nunca diga que já está pago.',
        );
    } else if (o.status === 'pago') {
        const day = dayBr(o.paid_at);
        lines.push(`- Situação: PAGO${day ? ` (${day})` : ''}. Pagamento confirmado.`);
    }
    lines.push('- Não peça os dados deste pedido de novo e não mande o resumo dele de novo.');
    return lines.filter(Boolean).join('\n');
}

export interface DeliveryMarks {
    /** Resposta sem os marcadores (é o que a cliente vê). */
    text: string;
    /** Avisar o dono (a Camila continua atendendo). */
    alert: string | null;
    /** Chamar uma pessoa (a IA pausa nesta conversa). */
    handoff: string | null;
}

const MARKER = /\[\s*(AVISAR[_ ]DONO|CHAMAR[_ ]PESSOA)\s*:?\s*([^\]]*)\]/gi;
const HAS_MARKER = /\[\s*(?:AVISAR[_ ]DONO|CHAMAR[_ ]PESSOA)\b/i;

/** Tira os marcadores da resposta (a cliente nunca vê) e diz o que fazer com eles. Sem marcador, a resposta fica igual. */
export function takeDeliveryMarkers(reply: string): DeliveryMarks {
    if (!HAS_MARKER.test(reply)) return { text: reply, alert: null, handoff: null };
    let alert: string | null = null;
    let handoff: string | null = null;
    const text = reply
        .replace(MARKER, (_m, kind: string, reason: string) => {
            const r = reason.trim().slice(0, 200) || 'sem detalhe';
            if (/chamar/i.test(kind)) handoff = r;
            else alert = r;
            return '';
        })
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
    if (text) return { text, alert, handoff };
    // A resposta era só o marcador: sai uma frase pronta.
    return {
        text: handoff ? 'Vou chamar uma pessoa da equipe para cuidar disso. Só um instante! 🙏' : 'Anotei! A equipe vai ajustar e confirmar com você por aqui. 😊',
        alert,
        handoff,
    };
}

export type DeliveryRequest = 'cancelar' | 'reclamacao' | 'remarcar' | 'endereco' | 'pagamento';

const REQUEST_RULES: [DeliveryRequest, RegExp][] = [
    ['cancelar', /\b(?:cancel\w*|desist\w*|nao quero mais|nao vou (?:mais )?querer|devolv\w*|reembols\w*|estorn\w*)\b/],
    ['reclamacao', /\b(?:reclam\w*|absurd\w*|pessim\w*|horrivel|procon|enganad\w*|defeit\w*|veio errad\w*|veio quebrad\w*|veio faltando|descaso|palhacada)\b/],
    ['remarcar', /\b(?:remarc\w*|reagend\w*|(?:pra|para|em|num|noutro) outro dia|outra data|outro horario|(?:mudar|trocar) (?:o dia|a data)|nao vou estar|nao estarei|nao estou em casa|nao to em casa|nao vou poder receber|nao posso receber|nao consigo receber|nao vai ter ninguem|nao tem ninguem|vou viajar|estou viajando|to viajando|(?:hoje|amanha) nao (?:posso|consigo|vou estar|estarei))\b/],
    ['endereco', /\b(?:(?:mudar|trocar|alterar|corrigir) (?:o |de |meu )?endereco|endereco (?:errado|novo|diferente|esta errado|ta errado)|outro endereco|mudei de (?:casa|endereco))\b/],
    ['pagamento', /\b(?:pix|cartao|credito|debito|parcel\w*|boleto|maquininha|transferencia)\b/],
];

/** O que a cliente pediu sobre o pedido na entrega (pode ser mais de uma coisa). */
export function deliveryRequests(text: string | null | undefined): DeliveryRequest[] {
    const t = foldText(String(text || '')).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ');
    return REQUEST_RULES.filter(([, re]) => re.test(t)).map(([kind]) => kind);
}

const HANDOFF_KINDS: DeliveryRequest[] = ['cancelar', 'reclamacao'];

export const REQUEST_LABEL: Record<DeliveryRequest, string> = {
    cancelar: 'quer cancelar o pedido',
    reclamacao: 'reclamação',
    remarcar: 'quer remarcar a entrega (ou não vai estar em casa)',
    endereco: 'quer mudar o endereço da entrega',
    pagamento: 'pergunta sobre a forma de pagamento',
};

/** A resposta disse que vai chamar uma pessoa ("vou chamar uma pessoa da equipe"). */
export function claimsHandoff(reply: string | null | undefined): boolean {
    const t = foldText(String(reply || '')).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ');
    return /\b(?:vou|vamos|irei|ja vou)\s+(?:chamar|acionar|transferir)\b.{0,30}\b(?:pessoa|alguem|atendente|responsavel|gerente|supervisor|humano)\b/.test(t);
}

export interface ClientTurns {
    /** Mensagens da cliente desta rodada (desde a última resposta). */
    current: string[];
    /** Mensagens da cliente das rodadas anteriores. */
    earlier: string[];
}

/**
 * Separa as mensagens da conversa (mais antigas primeiro, já com a resposta
 * que acabou de sair no fim) em "desta rodada" e "de antes".
 */
export function splitClientTurns(rows: { content: string | null; from_me: boolean }[]): ClientTurns {
    let end = rows.length;
    while (end > 0 && rows[end - 1].from_me) end--;
    let start = end;
    while (start > 0 && !rows[start - 1].from_me) start--;
    const text = (r: { content: string | null }) => String(r.content || '');
    return {
        current: rows.slice(start, end).map(text),
        earlier: rows.slice(0, start).filter(r => !r.from_me).map(text),
    };
}

/** Aviso para o dono no WhatsApp. */
export function deliveryAlertText(i: {
    handoff: boolean;
    reason: string;
    name: string | null;
    phone: string;
    message: string;
    order: DeliveryOrder;
    chatUrl: string | null;
}): string {
    const valor = formatBRL(i.order.total_price);
    const pedido = `${i.order.product_name || 'Produto'}${valor ? ` — ${valor}` : ''}${i.order.delivery_date ? ` · entrega ${formatDateBr(i.order.delivery_date)}` : ''}`;
    return [
        i.handoff ? '🙋 *Entrega: a cliente precisa de uma pessoa*' : '📅 *Entrega: pedido da cliente*',
        '',
        `📝 *O que foi:* ${i.reason}`,
        `👤 *Cliente:* ${i.name || 'Não informado'}`,
        `📱 *WhatsApp:* ${i.phone}`,
        `📦 *Pedido:* ${pedido}`,
        `💬 *Mensagem:* "${i.message.slice(0, 300)}"`,
        i.chatUrl ? `🔗 ${i.chatUrl}` : null,
        '',
        i.handoff ? 'A IA foi pausada nesta conversa. Responda pelo chat do CRM.' : 'Resolva na Logzz e confirme com ela pelo chat do CRM.',
    ].filter(l => l !== null).join('\n');
}

/** Avisos já mandados (cliente + motivo), para não repetir o mesmo em 2 horas. */
const sentAlerts = new Map<string, number>();
const ALERT_REPEAT_MS = 2 * 3_600_000;

function alreadyAlerted(contactId: string, reason: string, now: number): boolean {
    for (const [k, at] of sentAlerts) if (now - at > ALERT_REPEAT_MS) sentAlerts.delete(k);
    const key = `${contactId}|${foldText(reason)}`;
    if (sentAlerts.has(key)) return true;
    sentAlerts.set(key, now);
    return false;
}

export interface DeliveryTurn {
    db: Db;
    userId: string;
    order: DeliveryOrder;
    contact: { id: string; name: string | null };
    phone: string;
    conversationId: string;
    /** Mensagem que a Camila respondeu (texto ou áudio transcrito). */
    textMessage: string;
    /** Resposta que saiu (sem os marcadores). */
    reply: string;
    marks: { alert: string | null; handoff: string | null };
    alertChannel: AlertChannel;
    ownerPhone: string | null;
    chatUrl: string | null;
    correlationId: string;
    now?: Date;
}

/**
 * Depois da resposta da Camila: avisa o dono ou chama uma pessoa, conforme o
 * que a cliente pediu. O mesmo pedido nas últimas 2 horas não gera outro
 * aviso. Nunca lança erro.
 */
export async function afterDeliveryReply(t: DeliveryTurn): Promise<'chamou_pessoa' | 'avisou_dono' | null> {
    try {
        const now = t.now || new Date();
        const { data } = await t.db.from('messages').select('content, from_me')
            .eq('conversation_id', t.conversationId).gte('created_at', new Date(now.getTime() - ALERT_REPEAT_MS).toISOString())
            .order('created_at', { ascending: true }).limit(60);
        const turns = splitClientTurns((data || []) as { content: string | null; from_me: boolean }[]);
        const asked = deliveryRequests([...turns.current, t.textMessage].join('\n'));
        const before = new Set(deliveryRequests(turns.earlier.join('\n')));

        const askedHandoff = asked.filter(k => HANDOFF_KINDS.includes(k));
        const handoff = !!t.marks.handoff || askedHandoff.length > 0 || claimsHandoff(t.reply);
        const reasons = handoff
            ? [t.marks.handoff, ...askedHandoff.map(k => REQUEST_LABEL[k])]
            : [t.marks.alert, ...asked.filter(k => !before.has(k)).map(k => REQUEST_LABEL[k])];
        const reason = [...new Set(reasons.filter((r): r is string => !!r))].join('; ') || (handoff ? 'a Camila disse que ia chamar uma pessoa' : '');
        if (!reason) return null;
        if (!handoff && alreadyAlerted(t.contact.id, reason, now.getTime())) {
            console.log(`[DELIVERY_CHAT] [${t.correlationId}] O mesmo aviso já foi para o dono nas últimas 2 horas | motivo=${reason}`);
            return null;
        }

        const message = turns.current.length ? turns.current.join(' / ') : t.textMessage;
        if (handoff) {
            await t.db.from('contacts').update({ ai_tag: 'HUMANO' }).eq('id', t.contact.id).or('ai_tag.is.null,ai_tag.neq.OPT_OUT');
            void notifyUser(t.userId, 'message', handoffPush(t.contact.id, t.contact.name, t.phone, 'Entrega: a cliente precisa de uma pessoa'));
        }
        let sent = false;
        if (t.ownerPhone) {
            sent = await NotificationService.sendSaleNotification(t.alertChannel, deliveryAlertText({
                handoff, reason, name: t.contact.name, phone: t.phone, message, order: t.order, chatUrl: t.chatUrl,
            }), t.ownerPhone, handoff ? 'Entrega: chamar pessoa' : 'Entrega: aviso ao dono');
        }
        console.log(`[DELIVERY_CHAT] [${t.correlationId}] ${handoff ? 'Chamou uma pessoa (IA pausada)' : 'Avisou o dono'} | motivo=${reason} | aviso no WhatsApp=${sent}`);
        return handoff ? 'chamou_pessoa' : 'avisou_dono';
    } catch (err) {
        console.error(`[DELIVERY_CHAT] [${t.correlationId}] Erro depois da resposta:`, err instanceof Error ? err.message : err);
        return null;
    }
}
