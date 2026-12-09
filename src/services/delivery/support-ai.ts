/**
 * IA do número de suporte (avisos de entrega). Quando a cliente escreve no
 * número de suporte, quem responde é esta IA. Ela cuida do pedido, da data
 * da entrega, de remarcação e de dúvidas de pagamento, mas não vende e não
 * fecha pedido: para comprar de novo ou tirar dúvida de produto, passa o
 * WhatsApp de vendas. Remarcação vira alerta para o dono; cancelamento ou
 * reclamação chamam uma pessoa (a IA pausa nesta conversa).
 */
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { chatCompletion } from '@/lib/openai-chat';
import { LANGUAGE_GUARD } from '@/lib/constants';
import { evolutionApi } from '@/lib/evolution';
import { AIService } from '@/services/whatsapp/ai';
import { MessageService } from '@/services/whatsapp/messages';
import { NotificationService, type AlertChannel } from '@/services/whatsapp/notifications';
import { formatBRL } from '@/services/whatsapp/product-sheet';
import { buildDateTimeContext, splitIntoBubbles, toWhatsAppFormat } from '@/services/whatsapp/rules';
import { claimsOrderConfirmed } from '@/services/orders/order-data';
import { notifyUser } from '@/services/push/push';
import { handoffPush } from '@/services/push/push-content';
import { NOTICE_KINDS, firstName, formatDateBr, formatPhoneBr, weekdayPt } from './notice-text';
import { getNoticeSettings } from './notices';

export interface SupportConfig {
    instanceId: string;
    companyName: string;
    supportPhone: string | null;
    salesPhone: string | null;
    /** Algum aviso de entrega está ligado. */
    anyOn: boolean;
}

/** Número de suporte do dono e seus dados (ou null, se ele não escolheu um). */
export async function getSupportConfig(userId: string): Promise<SupportConfig | null> {
    const s = await getNoticeSettings(userId);
    if (!s.supportInstanceId) return null;
    return {
        instanceId: s.supportInstanceId,
        companyName: s.companyName.trim(),
        supportPhone: s.supportPhone,
        salesPhone: s.salesPhone,
        anyOn: NOTICE_KINDS.some(k => s.on[k]),
    };
}

/**
 * Mensagem que a vendedora manda logo depois de confirmar o pedido: as
 * novidades da entrega vão chegar pelo suporte. Só com algum aviso ligado e
 * o WhatsApp do suporte preenchido (e nunca pelo próprio número de suporte).
 */
export function supportAnnouncement(cfg: SupportConfig | null, currentInstanceId: string): string | null {
    if (!cfg || !cfg.anyOn || !cfg.supportPhone || cfg.instanceId === currentInstanceId) return null;
    const empresa = cfg.companyName || 'nossa loja';
    return `📦 As novidades da sua entrega vão chegar pelo nosso suporte, *${empresa}*: ${formatPhoneBr(cfg.supportPhone)}. Salva o contato pra não perder nenhum aviso! 😉`;
}

const ANNOUNCED = /novidades da sua entrega v[aã]o chegar pelo nosso suporte/i;

/** A resposta acabou de dizer que o pedido está confirmado e a cliente ainda não recebeu o número do suporte. */
export function needsSupportAnnouncement(reply: string, history: { role: string; content: string | null }[]): boolean {
    if (!claimsOrderConfirmed(reply)) return false;
    return !history.some(m => m.role === 'assistant' && ANNOUNCED.test(m.content || ''));
}

export interface SupportOrder {
    status: string;
    product_name: string | null;
    variation: string | null;
    quantity: number | null;
    total_price: number | string | null;
    delivery_date: string | null;
    logzz_status: string | null;
    created_at: string;
}

const STATUS_TEXT: Record<string, string> = {
    lancar: 'pedido recebido; ainda vai ser enviado para a entrega',
    lancado: 'pedido enviado para a entrega',
    entregue: 'entregue',
    frustrado: 'a entrega não deu certo (precisa remarcar)',
    cancelado: 'cancelado',
};

const dayBr = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit' });

/** Pedidos da cliente em texto, para a IA do suporte. */
export function describeOrders(orders: SupportOrder[]): string {
    if (!orders.length) return 'Nenhum pedido encontrado no sistema para este WhatsApp.';
    return orders.map((o, i) => {
        const product = `${o.product_name || 'Produto'}${o.variation ? ` — ${o.variation}` : ''}${o.quantity && o.quantity > 1 ? ` (${o.quantity} unidades)` : ''}`;
        const valor = formatBRL(o.total_price);
        const parts = [
            product,
            valor ? `valor ${valor}, pago na entrega` : null,
            `situação: ${STATUS_TEXT[o.status] || o.status}${o.logzz_status ? ` (transportadora: ${o.logzz_status})` : ''}`,
            o.delivery_date ? `entrega marcada para ${weekdayPt(o.delivery_date)}, ${formatDateBr(o.delivery_date)}` : 'data da entrega ainda não informada',
            `pedido feito em ${dayBr(o.created_at)}`,
        ].filter(Boolean);
        return `${i + 1}. ${parts.join('; ')}.`;
    }).join('\n');
}

/** Instruções da IA do suporte. */
export function supportSystemPrompt(i: { companyName: string; salesPhone: string | null; ordersText: string; clientName: string; dateTime: string }): string {
    const empresa = i.companyName || 'loja';
    const vendas = i.salesPhone ? `o WhatsApp de vendas: ${formatPhoneBr(i.salesPhone)}` : 'o mesmo WhatsApp onde ela fez o pedido';
    return `
Você é o atendimento de SUPORTE da ${empresa} no WhatsApp. Este número cuida só de pedidos já feitos: entrega, data, remarcação e pagamento na entrega. Você não é vendedora e não tem nome de pessoa: se precisar se apresentar, diga que é o suporte da ${empresa}.

${LANGUAGE_GUARD}

PEDIDOS DESTA CLIENTE (dados do sistema; use só isto, nunca invente):
${i.ordersText}
${i.clientName ? `Primeiro nome da cliente: ${i.clientName}.` : ''}
${i.dateTime}

O QUE FAZER:
- Dúvida sobre o pedido ou a entrega: responda com os dados acima. Nunca invente data, horário, prazo, código de rastreio ou nome de entregador. Se a data ainda não foi informada, diga que assim que a entrega for agendada ela recebe o aviso por aqui.
- Ela confirma que vai receber (ex.: "sim", "vai ter gente em casa"): agradeça e confirme a data, bem curto.
- Pagamento: é feito na entrega. Se ela perguntar se aceita pix, cartão ou outra forma, diga que vai confirmar com a equipe e que a resposta vem por aqui, e termine com [AVISAR_DONO: pergunta sobre forma de pagamento].
- Remarcar a entrega: pergunte o melhor dia para receber. Quando ela disser o dia, responda que anotou e que a equipe vai remarcar e confirmar por aqui, e termine com [AVISAR_DONO: remarcar para <o dia que ela pediu>].
- Não vai estar em casa, quer outra pessoa recebendo ou quer mudar o endereço: anote o que ela pediu, diga que a equipe vai ajustar e confirmar por aqui, e termine com [AVISAR_DONO: <o que ela pediu>].
- Quer cancelar, está reclamando, recebeu algo errado ou com defeito, pede para falar com uma pessoa, ou pede algo que você não consegue resolver: diga com gentileza que vai chamar uma pessoa da equipe para cuidar disso, e termine com [CHAMAR_PESSOA: <motivo curto>].
- Quer comprar de novo, ver outro produto ou tirar dúvida sobre o produto (tamanho, como usar, preço, promoção): diga que quem cuida disso é a nossa equipe de vendas e passe ${vendas}. Não venda, não passe preço e não feche pedido por aqui.
- Fala de um pedido que não aparece acima: peça o nome completo usado no pedido e a cidade. Quando ela mandar, diga que a equipe vai conferir e responder por aqui, e termine com [AVISAR_DONO: procurar o pedido da cliente].

JEITO DE FALAR:
- Mensagens curtas, educadas e claras, como um bom atendente de suporte. Emoji só de vez em quando.
- Chame a cliente pelo primeiro nome quando souber.
- Se ela só agradecer ou disser "ok", responda bem curto.
- Se perguntarem se você é robô: diga com honestidade que é o atendimento automático do suporte e que uma pessoa da equipe pode assumir.
- Negrito no WhatsApp é com UM asterisco (*assim*). Sem títulos, tabelas ou links.
- [AVISAR_DONO: ...] e [CHAMAR_PESSOA: ...] vão no FIM da mensagem, só na mensagem em que ela trouxe o pedido novo (não repita nas mensagens seguintes). A cliente não vê esses marcadores.
`.trim();
}

export interface ParsedSupportReply {
    text: string;
    /** Avisar o dono (a IA continua atendendo). */
    alert: string | null;
    /** Chamar uma pessoa (a IA pausa nesta conversa). */
    handoff: string | null;
}

/** Tira os marcadores da resposta e diz o que fazer com eles. */
export function parseSupportReply(reply: string): ParsedSupportReply {
    let alert: string | null = null;
    let handoff: string | null = null;
    const text = reply
        .replace(/\[\s*(AVISAR[_ ]DONO|CHAMAR[_ ]PESSOA)\s*:?\s*([^\]]*)\]/gi, (_m, kind: string, reason: string) => {
            const r = reason.trim().slice(0, 200) || 'sem detalhe';
            if (/chamar/i.test(kind)) handoff = r;
            else alert = r;
            return '';
        })
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
    return { text, alert, handoff };
}

/** Alerta para o dono quando o suporte precisa dele. */
export function supportAlertText(i: { handoff: boolean; reason: string; name: string | null; phone: string; message: string; order: SupportOrder | null }): string {
    const valor = i.order ? formatBRL(i.order.total_price) : null;
    const pedido = i.order
        ? `${i.order.product_name || 'Produto'}${valor ? ` — ${valor}` : ''}${i.order.delivery_date ? ` · entrega ${formatDateBr(i.order.delivery_date)}` : ''}`
        : null;
    return [
        i.handoff ? '🙋 *Suporte: a cliente precisa de uma pessoa*' : '📅 *Suporte: pedido da cliente*',
        '',
        `📝 *O que foi:* ${i.reason}`,
        `👤 *Cliente:* ${i.name || 'Não informado'}`,
        `📱 *WhatsApp:* ${i.phone}`,
        pedido ? `📦 *Pedido:* ${pedido}` : null,
        `💬 *Mensagem:* "${i.message.slice(0, 300)}"`,
        '',
        i.handoff ? 'A IA foi pausada nesta conversa. Responda pelo chat do CRM.' : 'Resolva (na Logzz, se for entrega) e confirme com ela pelo chat do CRM.',
    ].filter(l => l !== null).join('\n');
}

/** Etiquetas que fazem o suporte ficar quieto. "Pedido fechado" não: o suporte não vende. */
export const SUPPORT_PAUSE_TAGS = ['HUMANO', 'OPT_OUT'];

export interface SupportTurn {
    profile: { id: string; openai_api_key: string | null; notification_whatsapp: string | null };
    instanceId: string;
    contact: { id: string; ai_tag: string | null; name: string | null };
    conversationId: string;
    remoteJid: string;
    phone: string;
    textMessage: string;
    messageKeyId: string;
    alertChannel: AlertChannel;
    correlationId: string;
    config: SupportConfig;
    /** Só nos testes: sem esperas. */
    pauseMs?: number;
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const sameReason = (a: unknown, b: string) => typeof a === 'string' && a.trim().toLowerCase() === b.trim().toLowerCase();

/** Responde a mensagem que chegou no número de suporte. Erro da OpenAI sobe (o job tenta de novo). */
export async function answerAsSupport(t: SupportTurn): Promise<void> {
    const db = getSupabaseAdmin();
    const pause = (ms: number) => sleep(t.pauseMs ?? ms);
    if (t.contact.ai_tag && SUPPORT_PAUSE_TAGS.includes(t.contact.ai_tag)) return;
    if (!t.profile.openai_api_key) return;

    // Igual ao atendimento de vendas: só a mensagem mais nova da cliente é respondida.
    await pause(500);
    const handled = `HANDLED_${t.messageKeyId}`;
    const { data: lock } = await db.from('contacts').update({ last_message_id: handled })
        .eq('id', t.contact.id).eq('last_message_id', t.messageKeyId).select('id').maybeSingle();
    if (!lock) {
        console.log(`[SUPPORT_AI] [${t.correlationId}] Chegou mensagem mais nova; esta não é respondida.`);
        return;
    }

    const since = new Date(Date.now() - 120 * 86_400_000).toISOString();
    const [{ data: history }, { data: ordersData }] = await Promise.all([
        // Só a conversa do número de suporte (a conversa de vendas fica de fora).
        db.from('messages').select('content, from_me').eq('conversation_id', t.conversationId).eq('instance_id', t.instanceId)
            .order('created_at', { ascending: false }).limit(30),
        db.from('orders').select('status, product_name, variation, quantity, total_price, delivery_date, logzz_status, created_at')
            .eq('user_id', t.profile.id).eq('contact_id', t.contact.id).gte('created_at', since)
            .order('created_at', { ascending: false }).limit(3),
    ]);
    const orders = (ordersData || []) as SupportOrder[];
    const messages = ((history || []) as { content: string | null; from_me: boolean }[])
        .reverse().map(m => ({ role: m.from_me ? 'assistant' : 'user', content: m.content || '' }));
    const system = supportSystemPrompt({
        companyName: t.config.companyName,
        salesPhone: t.config.salesPhone,
        ordersText: describeOrders(orders),
        clientName: firstName(t.contact.name),
        dateTime: buildDateTimeContext(),
    });

    const response = await chatCompletion(t.profile.openai_api_key, {
        messages: [{ role: 'system', content: system }, ...messages],
        temperature: 0.4,
        maxTokens: 400,
    }, 30000);
    await AIService.handleResponseStatus(response);
    const data = await response.json();
    const raw: string | null = data.choices?.[0]?.message?.content || null;
    if (!raw) throw new Error('A IA do suporte respondeu vazio.');

    const { data: latest } = await db.from('contacts').select('last_message_id').eq('id', t.contact.id).maybeSingle();
    if (latest && latest.last_message_id !== handled) {
        console.log(`[SUPPORT_AI] [${t.correlationId}] A cliente mandou outra mensagem; a próxima resposta cobre tudo.`);
        return;
    }

    const parsed = parseSupportReply(raw);
    const reason = parsed.handoff || parsed.alert;
    // O mesmo pedido já foi passado para o dono nas últimas 2 horas: não manda de novo.
    let repeated = false;
    if (parsed.alert && !parsed.handoff) {
        const { data: recent } = await db.from('messages').select('payload').eq('conversation_id', t.conversationId)
            .eq('from_me', true).gte('created_at', new Date(Date.now() - 2 * 3_600_000).toISOString()).limit(30);
        repeated = ((recent || []) as { payload: Record<string, unknown> | null }[])
            .some(m => m.payload?.source === 'support_ai' && sameReason(m.payload?.alert, parsed.alert as string));
    }

    const reply = toWhatsAppFormat(parsed.text) || 'Oi! Aqui é o suporte. Me conta como posso te ajudar com o seu pedido. 😊';
    const bubbles = splitIntoBubbles(reply);
    for (const [index, bubble] of bubbles.entries()) {
        try {
            await evolutionApi.sendPresence(t.alertChannel.instance_name, t.remoteJid, 'composing');
        } catch { /* "digitando…" é só enfeite */ }
        await pause(Math.min(Math.max(bubble.length * 20, 800), 3000));
        const sent = await MessageService.send(t.instanceId, t.remoteJid, bubble);
        const last = index === bubbles.length - 1;
        await db.from('messages').insert({
            user_id: t.profile.id,
            conversation_id: t.conversationId,
            instance_id: t.instanceId,
            contact_id: t.contact.id,
            from_me: true,
            content: bubble,
            type: 'text',
            status: sent?.success ? 'sent' : 'failed',
            ai_generated: true,
            message_id: sent?.messageId,
            payload: { source: 'support_ai', ...(last && parsed.alert ? { alert: parsed.alert } : {}), ...(last && parsed.handoff ? { handoff: parsed.handoff } : {}) },
        });
        if (!last) await pause(400);
    }
    await db.from('conversations').update({ last_message: bubbles[bubbles.length - 1] || reply, last_message_at: new Date().toISOString() }).eq('id', t.conversationId);
    console.log(`[SUPPORT_AI] [${t.correlationId}] Respondido pelo suporte${parsed.handoff ? ' (chamou uma pessoa)' : parsed.alert ? (repeated ? ' (o mesmo aviso já tinha ido para o dono)' : ' (avisou o dono)') : ''}.`);

    if (parsed.handoff) {
        await db.from('contacts').update({ ai_tag: 'HUMANO' }).eq('id', t.contact.id);
        void notifyUser(t.profile.id, 'message', handoffPush(t.contact.id, t.contact.name, t.phone, 'Suporte: a cliente precisa de uma pessoa'));
    }
    if (reason && !repeated && t.profile.notification_whatsapp) {
        await NotificationService.sendSaleNotification(t.alertChannel, supportAlertText({
            handoff: !!parsed.handoff,
            reason,
            name: t.contact.name,
            phone: t.phone,
            message: t.textMessage,
            order: orders[0] || null,
        }), t.profile.notification_whatsapp, parsed.handoff ? 'Suporte: chamar pessoa' : 'Suporte: aviso ao dono');
    }
}
