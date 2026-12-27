/**
 * Textos dos avisos no celular. Ficam separados do envio para poderem ser testados.
 */

/** 'alert' = Vigia e Resumo diário: vai para todos os aparelhos da conta. */
export type PushKind = 'message' | 'sale' | 'alert';

export interface PushPayload {
    title: string;
    body: string;
    /** Endereço que abre quando a pessoa toca no aviso. */
    url: string;
    /** Avisos com a mesma etiqueta se substituem (ex.: várias mensagens da mesma conversa). */
    tag: string;
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

export function chatPath(contactId: string): string {
    return `/dashboard/chat?contactId=${encodeURIComponent(contactId)}`;
}

/** Mensagem nova de um cliente. */
export function messagePush(contactId: string, contactName: string | null, phone: string, text: string, type: 'text' | 'audio' | string): PushPayload {
    const who = contactName?.trim() || phone;
    const body = type === 'audio' ? '🎤 Mandou um áudio' : clip((text || '').replace(/\s+/g, ' ').trim() || 'Nova mensagem', 140);
    return { title: `💬 ${who}`, body, url: chatPath(contactId), tag: `chat-${contactId}` };
}

/** Cliente pediu uma pessoa ou pediu para parar de receber mensagens. */
export function handoffPush(contactId: string, contactName: string | null, phone: string, title: string): PushPayload {
    return { title: `⚠️ ${title}`, body: `${contactName?.trim() || phone} — a IA foi pausada nesta conversa.`, url: chatPath(contactId), tag: `chat-${contactId}` };
}

/** A IA não soube responder e perguntou ao dono (ela continua atendendo). */
export function questionPush(contactId: string, contactName: string | null, phone: string, reason: string): PushPayload {
    return { title: '❓ A IA não soube responder', body: `${contactName?.trim() || phone} — ${reason}`.slice(0, 160), url: chatPath(contactId), tag: `chat-${contactId}` };
}

/** Salão/clínica: a IA anotou um pedido de horário para o dono confirmar. */
export function bookingPush(contactId: string, contactName: string | null, phone: string, details: string): PushPayload {
    return { title: '📅 Pedido de horário', body: `${contactName?.trim() || phone} — ${details}`.slice(0, 160), url: chatPath(contactId), tag: `chat-${contactId}` };
}

/** Agenda: a IA marcou, remarcou ou desmarcou um horário. */
export function agendaPush(contactId: string, title: string, contactName: string | null, phone: string, details: string): PushPayload {
    return { title, body: `${contactName?.trim() || phone} — ${details}`.slice(0, 160), url: chatPath(contactId), tag: `chat-${contactId}` };
}

/** Venda fechada pela IA. */
export function salePush(orderId: string, customerName: string | null, product: string | null, valueText: string | null): PushPayload {
    const parts = [customerName?.trim() || 'Cliente', product?.trim() || null, valueText || null].filter(Boolean);
    return { title: '🎉 Nova venda!', body: parts.join(' · '), url: '/dashboard/pedidos', tag: `sale-${orderId}` };
}

/** A IA juntou os dados de um pedido de orçamento (modo orçamento/atendimento). */
export function quotePush(contactId: string, contactName: string | null, phone: string): PushPayload {
    return { title: '📝 Novo pedido de orçamento', body: `${contactName?.trim() || phone} — a IA juntou os dados. Mande o preço pela conversa.`.slice(0, 160), url: chatPath(contactId), tag: `chat-${contactId}` };
}
