/**
 * Regras puras da condução da venda (sem banco, sem rede) — testáveis com Vitest.
 * - mensagens escritas pelo dono aparecem marcadas para a IA;
 * - pausa curta quando o dono acabou de escrever;
 * - cliente que clicou de novo no anúncio não recebe a apresentação de novo;
 * - etapa da venda: depois do preço, o próximo passo é o CEP;
 * - emoji sozinho não vira uma resposta atrás da outra.
 */

export interface HistoryRow {
    content: string | null;
    from_me: boolean;
    ai_generated?: boolean | null;
    created_at?: string | null;
}

/** Marca das mensagens que o dono escreveu (maiúsculas: se a IA copiar, o filtro tira antes de enviar). */
export const OWNER_MESSAGE_TAG = '[DONO DA LOJA ESCREVEU]';

/** Mensagem escrita pelo dono (pelo Chat ao Vivo ou pelo celular), não pela IA. */
export function isOwnerMessage(row: HistoryRow): boolean {
    return row.from_me && row.ai_generated === false;
}

/** Histórico no formato da IA. As mensagens do dono vão marcadas, para ela seguir o que ele combinou. */
export function historyForAI(rows: HistoryRow[]): { role: 'assistant' | 'user'; content: string }[] {
    return rows.map(m => ({
        role: m.from_me ? 'assistant' as const : 'user' as const,
        content: isOwnerMessage(m) ? `${OWNER_MESSAGE_TAG} ${m.content || ''}` : (m.content || ''),
    }));
}

export const OWNER_MESSAGES_RULE = `[MENSAGENS DO DONO] As mensagens marcadas ${OWNER_MESSAGE_TAG} foram escritas pelo dono da loja, não por você. O que ele combinou vale (preço, condição, dia de entrega, dado que pediu): siga, nunca contradiga e não peça de novo o que ele já pediu e a cliente já respondeu. Continue a conversa a partir do que ele disse. Nunca escreva essa marca na sua resposta.`;

/** Minutos que a IA espera calada depois que o dono escreve numa conversa. */
export const OWNER_PAUSE_MINUTES = 10;

/** O dono escreveu nesta conversa há menos de N minutos? (a IA não fala por cima dele) */
export function ownerActiveRecently(rows: HistoryRow[], now: Date = new Date(), minutes = OWNER_PAUSE_MINUTES): boolean {
    const limit = now.getTime() - minutes * 60_000;
    return rows.some(r => isOwnerMessage(r) && !!r.created_at && new Date(r.created_at).getTime() >= limit);
}

const AD_GREETING_RE = /^\s*(ol[áa]|oi)[!,.]?\s+quero saber mais\b/i;

/**
 * Cliente que já conversou e clicou de novo no anúncio (mandou a mensagem pronta do anúncio).
 * Vale quando há resposta da loja com mais de 10 minutos.
 */
export function isReturningAdClick(text: string, rows: HistoryRow[], now: Date = new Date()): boolean {
    if (!AD_GREETING_RE.test(text || '')) return false;
    const limit = now.getTime() - 10 * 60_000;
    return rows.some(r => r.from_me && !!r.created_at && new Date(r.created_at).getTime() < limit);
}

export const RETURNING_CLIENT_RULE = `[CLIENTE VOLTANDO] Esta cliente já conversou com você antes e só clicou de novo no anúncio. NÃO se apresente de novo, não repita a abertura nem a mesma foto. Cumprimente como quem reencontra ("Oi de novo! 😊"), lembre em 1 frase do ponto em que vocês pararam (o que ela escolheu ou perguntou) e siga para o próximo passo da venda.`;

const PRICE_RE = /R\$\s?\d/;
const CEP_RE = /(^|\D)\d{5}-?\d{3}(\D|$)/;

/**
 * Próximo passo da venda com produto pago na entrega: a cliente já viu o preço e ainda não mandou o CEP
 * → o próximo passo é o CEP (cor, modelo e quantidade ficam para depois).
 */
export function salesStageHint(p: { rows: HistoryRow[]; hasCep: boolean; saleMode: string | null | undefined; isBuyer: boolean }): string | null {
    if (p.isBuyer || p.saleMode === 'link' || p.saleMode === 'orcamento' || p.saleMode === 'livre' || p.hasCep) return null;
    const priceShown = p.rows.some(r => r.from_me && PRICE_RE.test(r.content || ''));
    if (!priceShown) return null;
    if (p.rows.some(r => !r.from_me && CEP_RE.test(r.content || ''))) return null;
    return `[PRÓXIMO PASSO DA VENDA] A cliente já sabe o preço e ainda não mandou o CEP. Responda o que ela perguntou e termine pedindo o CEP com um motivo ("Me passa seu CEP que eu já vejo o dia que chega aí 😊"). Não pergunte cor, modelo, alça ou "1 ou kit" antes do CEP: isso vem depois. Se ela disser que não sabe o CEP, peça a cidade e o bairro.`;
}

/** Mensagem só de emoji/figurinha/"👍" (sem letras nem números). */
export function isEmojiOnly(text: string | null | undefined): boolean {
    const t = (text || '').trim();
    if (!t) return false;
    return !/[\p{L}\p{N}]/u.test(t);
}

/**
 * Emoji atrás de emoji: se a IA já respondeu a um emoji há menos de 5 minutos, não responde de novo
 * (antes a cliente mandava 5 emojis e recebia 5 vezes a mesma pergunta).
 * `rows` em ordem de conversa, com a mensagem atual da cliente por último.
 */
export function skipRepeatedEmoji(rows: HistoryRow[], now: Date = new Date()): boolean {
    if (!rows.length) return false;
    const current = rows[rows.length - 1];
    if (current.from_me || !isEmojiOnly(current.content)) return false;
    const limit = now.getTime() - 5 * 60_000;
    let sawReply = false;
    for (let i = rows.length - 2; i >= 0; i--) {
        const r = rows[i];
        if (r.created_at && new Date(r.created_at).getTime() < limit) return false;
        if (r.from_me) { sawReply = true; continue; }
        if (!sawReply) continue; // emojis mandados em sequência, antes de qualquer resposta
        return isEmojiOnly(r.content);
    }
    return false;
}
