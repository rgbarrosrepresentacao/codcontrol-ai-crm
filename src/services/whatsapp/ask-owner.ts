/**
 * A IA chama o dono quando não consegue resolver (conversa de venda, antes do pedido).
 * - Pergunta que ela não sabe (informação fora da ficha, foto não cadastrada, pedido especial):
 *   ela diz que vai perguntar para a equipe, continua vendendo e o dono recebe a pergunta.
 * - Situação que ela não consegue conduzir (cliente irritada, reclamação): ela chama uma
 *   pessoa e PAUSA na conversa.
 * Os marcadores [AVISAR_DONO: ...] e [CHAMAR_PESSOA: ...] são os mesmos da conversa de
 * entrega (takeDeliveryMarkers): a cliente nunca vê. Funções puras, para testar.
 */
import { foldText } from '@/services/logistics/coverage';

export type OwnerCall = { kind: 'perguntar' | 'chamar'; reason: string } | null;

const norm = (s: string | null | undefined) => foldText(String(s || '')).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

/** A IA disse que vai chamar uma pessoa (mesmo sem o marcador). */
export function saysWillCallPerson(reply: string | null | undefined): boolean {
    return /\b(?:vou|vamos|irei|ja vou)\s+(?:chamar|acionar|transferir|passar)\b.{0,30}\b(?:pessoa|alguem|atendente|responsavel|gerente|supervisor|humano)\b/.test(norm(reply));
}

/** A IA disse que vai perguntar para a equipe (mesmo sem o marcador). */
export function saysWillAskTeam(reply: string | null | undefined): boolean {
    const t = norm(reply);
    return /\b(?:vou|vamos|ja vou)\s+(?:perguntar|confirmar|verificar|checar|consultar|ver)\b.{0,25}\b(?:equipe|pessoal|time|responsavel|loja)\b/.test(t)
        || /\b(?:a equipe|o pessoal|alguem da equipe)\b.{0,30}\b(?:te )?(?:responde|respondem|vai (?:te )?responder|vao (?:te )?responder|te chama|te chamam|retorna|retornam)\b/.test(t);
}

/**
 * A IA não soube e só OFERECEU ajuda ("posso chamar alguém da equipe", "posso encaminhar")
 * ou disse que não tem a informação ("não tenho essa informação aqui"). Nesses casos o dono
 * também é avisado: a IA não promete nada, mas a cliente ficou sem resposta.
 */
export function saysDoesNotKnow(reply: string | null | undefined): boolean {
    const t = norm(reply);
    return /\bposso\s+(?:te\s+)?(?:chamar|encaminhar|perguntar|passar|pedir|acionar|consultar|verificar)\b.{0,40}\b(?:equipe|pessoa|alguem|atendente|responsavel|time|pessoal)\b/.test(t)
        || /\bnao tenho\b.{0,25}\b(?:informacao|informacoes|confirmacao|esse detalhe|essa resposta)\b/.test(t)
        || /\bnao tenho (?:isso |essa parte )?aqui\b/.test(t);
}

/* ─── Pedido de horário (modelos de salão e clínica) ────────────────────── */

/** As instruções mandam anotar pedido de horário? (modelos de salão e clínica) */
export function isBookingScript(...texts: (string | null | undefined)[]): boolean {
    return texts.some(t => foldText(t || '').includes('[avisar_dono: pedido de horario'));
}

export function isBookingCall(reason: string | null | undefined): boolean {
    return /^\s*pedido de horario/.test(foldText(reason || ''));
}

/** "PEDIDO DE HORÁRIO - Corte, sábado 14h, Ana" → "Corte, sábado 14h, Ana". */
export function bookingDetails(reason: string): string {
    return reason.replace(/^\s*pedido de hor[aá]rio\s*[-–—:]?\s*/i, '').trim() || 'veja os detalhes na conversa';
}

/** O que fazer depois da resposta da IA. Chamar uma pessoa vence perguntar. */
export function ownerCallFrom(marks: { alert: string | null; handoff: string | null }, reply: string, options: { booking?: boolean } = {}): OwnerCall {
    if (marks.handoff) return { kind: 'chamar', reason: marks.handoff };
    if (saysWillCallPerson(reply)) return { kind: 'chamar', reason: 'a IA disse que ia chamar uma pessoa' };
    if (marks.alert) return { kind: 'perguntar', reason: marks.alert };
    // Salão/clínica: ela disse que vai confirmar o horário e esqueceu o marcador.
    if (options.booking && saysWillAskTeam(reply) && /\bconfirmar\b.{0,20}\bhorario\b(?!\s+de\s+(?:funcionamento|atendimento))/.test(norm(reply))) {
        return { kind: 'perguntar', reason: 'PEDIDO DE HORÁRIO' };
    }
    if (saysWillAskTeam(reply)) return { kind: 'perguntar', reason: 'a IA disse que ia perguntar para a equipe' };
    if (saysDoesNotKnow(reply)) return { kind: 'perguntar', reason: 'a IA disse que não tem essa informação' };
    return null;
}

/* ─── Não avisar duas vezes ─────────────────────────────────────────────── */

const REPEAT_MS = 2 * 60 * 60 * 1000;
const sent = new Map<string, number>();

/** Mesmo cliente e mesmo tipo de aviso nas últimas 2 horas? (chamar uma pessoa sempre avisa) */
export function recentlyAsked(contactId: string, kind: 'perguntar' | 'chamar' | 'pedido' | 'orcamento' | `horario:${string}`, now: number = Date.now()): boolean {
    for (const [k, at] of sent) if (now - at > REPEAT_MS) sent.delete(k);
    if (kind === 'chamar') return false;
    const key = `${contactId}|${kind}`;
    if (sent.has(key)) return true;
    sent.set(key, now);
    return false;
}

/* ─── Cliente acha que comprou, mas o pedido não está registrado ─────────── */

/**
 * A cliente fala como quem já comprou ("tô aguardando", "quando chega?", "já mandei o endereço",
 * "vai trazer?"). Se ela não tem pedido no CRM, o dono precisa saber (caso Michele, 14/12):
 * a IA falou como se o pedido estivesse feito, mas ele nunca foi registrado.
 */
export function thinksOrderPlaced(clientText: string | null | undefined): boolean {
    const t = norm(clientText);
    return /\b(?:to|tou|estou|esto|fico|vou ficar|vou)\s+(?:aguardando|esperando)\b/.test(t)
        || /\b(?:aguardando|esperando)\s+(?:voces|vcs|o pedido|meu pedido|a entrega|o produto|chegar|trazer|levarem|trazerem|o macaquinho|o kit)\b/.test(t)
        || /\bquando\s+(?:chega|vai chegar|vem|vai vir|sai|vao trazer|vai ser entregue|entrega)\b/.test(t)
        || /\b(?:vai|vao|voces vao)\s+(?:trazer|mandar|entregar)\b.{0,30}\b(?:ou nao|hoje|amanha|quando)\b/.test(t)
        || /\bja\s+(?:mandei|passei|enviei|dei)\s+(?:tudo|o endereco|meu endereco|os dados|meus dados|o cep)\b/.test(t)
        || /\bja\s+(?:comprei|fiz o pedido|fechei|paguei)\b/.test(t)
        || /\bcade\s+(?:o|meu|a|minha)\s+(?:pedido|produto|entrega|encomenda)\b/.test(t);
}

/** A IA já falou de preço nesta conversa (houve conversa de venda)? */
export function priceTalked(history: { role: string; content: string | null }[]): boolean {
    return history.some(m => m.role === 'assistant' && /R\$\s?\d/.test(m.content || ''));
}

export function orderMissingText(o: { name: string | null; phone: string; question: string; chatUrl: string | null }): string {
    const question = o.question.replace(/\s+/g, ' ').trim().slice(0, 300);
    return [
        '⚠️ *Cliente acha que comprou, mas o pedido não está registrado*',
        '',
        `👤 *Cliente:* ${o.name?.trim() || 'Não informado'}`,
        `📱 *WhatsApp:* ${o.phone}`,
        question ? `💬 *Ela disse:* "${question}"` : null,
        o.chatUrl ? `🔗 ${o.chatUrl}` : null,
        '',
        'Não existe pedido dela em Pedidos. Confira a conversa: pode estar faltando um dado (nome completo, número da casa) ou o "sim" ao resumo.',
    ].filter((l): l is string => l !== null).join('\n');
}

/* ─── Textos ────────────────────────────────────────────────────────────── */

/** O que a IA recebe na conversa de venda quando o aviso ao dono está ligado. */
export const ASK_OWNER_CONTEXT = [
    '[QUANDO VOCÊ NÃO SOUBER] (exceção à regra "RESPOSTA NA HORA"; vale só para estes casos)',
    '- Se a cliente perguntar algo que não está na ficha nem no manual, pedir uma foto ou vídeo que você não tem, ou fizer um pedido especial (horário de entrega, trazer maquininha, condição diferente): diga que vai perguntar para a equipe e que eles respondem por aqui mesmo, e continue o atendimento normalmente (fale do que você sabe e siga a venda). Termine a mensagem com [AVISAR_DONO: <o que ela quer saber, curto>].',
    '- Se a cliente estiver irritada, reclamando, ou se for uma situação que você não consegue resolver e que trava a venda: diga com gentileza que vai chamar uma pessoa da equipe e termine a mensagem com [CHAMAR_PESSOA: <motivo curto>].',
    '- Nunca invente a resposta. Use cada marcador uma vez só, no fim da mensagem em que a dúvida apareceu (não repita nas seguintes). A cliente não vê os marcadores.',
].join('\n');

export function ownerCallText(o: {
    kind: 'perguntar' | 'chamar';
    reason: string;
    name: string | null;
    phone: string;
    question: string;
    chatUrl: string | null;
}): string {
    const booking = o.kind === 'perguntar' && isBookingCall(o.reason);
    const header = o.kind === 'chamar' ? '🙋 *A IA chamou você numa conversa*' : booking ? '📅 *Pedido de horário*' : '❓ *A IA não soube responder*';
    const question = o.question.replace(/\s+/g, ' ').trim().slice(0, 300);
    return [
        header,
        '',
        `👤 *Cliente:* ${o.name?.trim() || 'Não informado'}`,
        `📱 *WhatsApp:* ${o.phone}`,
        question ? `💬 *Ela disse:* "${question}"` : null,
        booking ? `🗓️ *Pedido:* ${bookingDetails(o.reason)}` : `📝 *${o.kind === 'chamar' ? 'Motivo' : 'O que ela quer saber'}:* ${o.reason}`,
        o.chatUrl ? `🔗 ${o.chatUrl}` : null,
        '',
        booking
            ? 'A IA disse que vai confirmar com a equipe. Veja a sua agenda e confirme o horário pelo chat do CRM.'
            : o.kind === 'chamar'
            ? 'A IA parou de responder nesta conversa. Responda você pelo chat do CRM.'
            : 'A IA continua atendendo. Responda essa dúvida você mesmo pela conversa. Dica: coloque a resposta na ficha do produto (Perguntas frequentes) e a IA passa a saber da próxima vez.',
    ].filter((l): l is string => l !== null).join('\n');
}

/* ─── Orçamento: a IA mandou o "Pedido de orçamento" ────────────────────── */

/** A resposta da IA traz o resumo "📝 *Pedido de orçamento*" (modo orçamento/atendimento). */
export function isQuoteSummary(reply: string | null | undefined): boolean {
    return /pedido de or[cç]amento/i.test(String(reply || '')) && /servi[cç]o\s*\/?\s*produto|detalhes/i.test(String(reply || ''));
}

/** Só as linhas do resumo (do título até a última linha com "•"), sem a pergunta final. */
export function quoteSummaryLines(reply: string): string {
    const lines = reply.split('\n');
    const start = lines.findIndex(l => /pedido de or[cç]amento/i.test(l));
    if (start < 0) return '';
    const body = lines.slice(start + 1).filter(l => /^\s*[•\-*]/.test(l));
    return body.map(l => l.trim()).join('\n').slice(0, 900);
}

export function quoteRequestText(o: { name: string | null; phone: string; summary: string; chatUrl: string | null }): string {
    return [
        '📝 *Novo pedido de orçamento*',
        '',
        `👤 *Cliente:* ${o.name?.trim() || 'Não informado'}`,
        `📱 *WhatsApp:* ${o.phone}`,
        o.summary ? `\n${o.summary}` : null,
        o.chatUrl ? `\n🔗 ${o.chatUrl}` : null,
        '',
        'A IA avisou que a equipe manda o orçamento por aqui. Responda o preço você mesmo pela conversa.',
    ].filter((l): l is string => l !== null).join('\n');
}
