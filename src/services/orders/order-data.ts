/**
 * Pacote 2 — Dados do pedido (funções puras, testáveis).
 * A IA só fecha a venda com os dados de entrega completos e depois que a
 * cliente confirma o resumo do pedido.
 */

import { formatBRL, parseBRL, matchesOption } from '@/services/whatsapp/product-sheet';
import { foldText, type CepAddress } from '@/services/logistics/coverage';

/** Marcador que a IA usa no início do resumo (ver ORDER_CLOSING_GUARD). */
export const ORDER_SUMMARY_MARKER = 'Resumo do pedido';

export interface OrderData {
    nome: string | null;
    cpf: string | null;
    cep: string | null;
    rua: string | null;
    numero: string | null;
    complemento: string | null;
    bairro: string | null;
    cidade: string | null;
    estado: string | null;
    ponto_referencia: string | null;
    produto: string | null;
    variacao: string | null;
    quantidade: number;
    valor_total: number | null;
    usou_promocao: boolean;
    preferencia_entrega: string | null;
    observacoes: string | null;
    cliente_confirmou: boolean;
}

function str(v: unknown): string | null {
    if (v === null || v === undefined) return null;
    const s = String(v).trim();
    if (!s || /^(null|undefined|n\/a|não informado|nao informado|-)$/i.test(s)) return null;
    return s;
}

function bool(v: unknown): boolean {
    if (typeof v === 'boolean') return v;
    return /^(true|sim|yes|1)$/i.test(String(v ?? '').trim());
}

/** Normaliza o JSON devolvido pelo extrator (campos vazios viram null). */
export function normalizeOrderData(raw: unknown): OrderData | null {
    if (!raw || typeof raw !== 'object') return null;
    const r = raw as Record<string, unknown>;
    const qty = Number.parseInt(String(r.quantidade ?? '1'), 10);
    const valor = typeof r.valor_total === 'number' ? r.valor_total : parseBRL(str(r.valor_total));
    const cepDigits = (str(r.cep) || '').replace(/\D/g, '');
    return {
        nome: str(r.nome),
        cpf: str(r.cpf),
        cep: cepDigits.length === 8 ? `${cepDigits.slice(0, 5)}-${cepDigits.slice(5)}` : str(r.cep),
        rua: str(r.rua),
        numero: str(r.numero),
        complemento: str(r.complemento),
        bairro: str(r.bairro),
        cidade: str(r.cidade),
        estado: str(r.estado)?.toUpperCase() ?? null,
        ponto_referencia: str(r.ponto_referencia),
        produto: str(r.produto),
        variacao: str(r.variacao),
        quantidade: Number.isFinite(qty) && qty > 0 ? qty : 1,
        valor_total: valor !== null && Number.isFinite(valor) && valor > 0 ? valor : null,
        usou_promocao: bool(r.usou_promocao),
        preferencia_entrega: str(r.preferencia_entrega),
        observacoes: str(r.observacoes),
        cliente_confirmou: bool(r.cliente_confirmou),
    };
}

const REQUIRED: { key: keyof OrderData; label: string }[] = [
    { key: 'nome', label: 'nome completo' },
    { key: 'cep', label: 'CEP' },
    { key: 'rua', label: 'rua' },
    { key: 'numero', label: 'número da casa' },
    { key: 'bairro', label: 'bairro' },
    { key: 'cidade', label: 'cidade' },
    { key: 'produto', label: 'produto' },
];

/** Lista (em português) o que falta para o pedido poder ser lançado. */
/** Opções cadastradas na ficha (tamanhos/cores). Vazio = produto sem variação. */
export interface VariationOptions { sizes?: string[]; colors?: string[] }

export function missingOrderFields(o: OrderData | null, variations: VariationOptions = {}): string[] {
    const sizes = variations.sizes || [];
    const colors = variations.colors || [];
    if (!o) {
        return [
            ...REQUIRED.map(r => r.label),
            ...(sizes.length ? ['tamanho'] : []),
            ...(colors.length ? ['cor'] : []),
        ];
    }
    const missing = REQUIRED.filter(r => !o[r.key]).map(r => r.label);
    const cepDigits = (o.cep || '').replace(/\D/g, '');
    if (o.cep && cepDigits.length !== 8) missing.push('CEP válido (8 números)');
    // Tamanho/cor só contam se forem uma das opções cadastradas na ficha.
    if (sizes.length && !matchesOption(o.variacao, sizes)) missing.push(`tamanho (${sizes.join(', ')})`);
    if (colors.length && !matchesOption(o.variacao, colors)) missing.push(`cor (${colors.join(', ')})`);
    return missing;
}

/** A mensagem é o resumo do pedido enviado pela IA? */
export function isOrderSummary(text: string | null | undefined): boolean {
    return !!text && text.toLowerCase().includes(ORDER_SUMMARY_MARKER.toLowerCase());
}

/** Quantas mensagens para trás procurar o último "Resumo do pedido". */
export const SUMMARY_LOOKBACK = 20;

/**
 * A cliente pode estar confirmando um pedido? Sim quando a IA mandou um
 * "Resumo do pedido" nas últimas mensagens. A resposta da IA sai em vários
 * balões (o resumo quase nunca é o último) e a cliente pode perguntar algo
 * antes de dizer "sim". Quem decide se ela confirmou é o extrator
 * (cliente_confirmou) junto com a trava de dados.
 */
export function hasRecentOrderSummary(history: Array<{ role: string; content: string | null }>, lookback = SUMMARY_LOOKBACK): boolean {
    return history.slice(-lookback).some(m => m.role === 'assistant' && isOrderSummary(m.content));
}

/** A IA disse à cliente que o pedido está confirmado/registrado? */
export function claimsOrderConfirmed(text: string | null | undefined): boolean {
    return !!text && /pedido\s+(?:foi\s+|est[aá]\s+|j[aá]\s+(?:est[aá]\s+|foi\s+)?)?(?:confirmad|registrad|anotad|finalizad)/i.test(text);
}

const STREET_WORDS = new Set([
    'rua', 'r', 'avenida', 'av', 'travessa', 'tv', 'trav', 'estrada', 'est', 'rodovia', 'rod', 'alameda', 'al',
    'praca', 'pca', 'largo', 'beco', 'quadra', 'qd', 'conjunto', 'cj', 'residencial', 'loteamento', 'via',
    'de', 'da', 'do', 'das', 'dos', 'e', 'numero', 'n', 'no', 'casa',
]);

/** Palavras que identificam a rua (sem tipo de via, preposição e números). */
function streetTokens(s: string): string[] {
    return foldText(s)
        .replace(/[^a-z0-9 ]/g, ' ')
        .split(' ')
        .filter(t => t && !STREET_WORDS.has(t) && !/^n?\d+[a-z]?$/.test(t));
}

/**
 * O endereço que a cliente deu bate com o CEP? Os Correios dizem de qual rua
 * é o CEP; se a cliente falou outra rua, o entregador vai se perder. Não trava
 * a venda (ela já confirmou), mas avisa o dono para conferir antes de lançar.
 */
export function addressMismatchWarning(o: Pick<OrderData, 'rua' | 'bairro'>, cep: CepAddress): string | null {
    if (!cep.street || !o.rua) return null;
    const official = streetTokens(cep.street);
    const told = streetTokens(o.rua);
    if (!official.length || !told.length) return null;
    if (told.some(t => official.includes(t))) return null;
    const oficial = `${cep.street}${cep.neighborhood ? ` (${cep.neighborhood})` : ''}`;
    const informado = `"${o.rua}"${o.bairro ? ` (${o.bairro})` : ''}`;
    return `⚠️ CONFERIR ENDEREÇO: o CEP ${cep.cep} é da ${oficial}, mas a cliente informou ${informado}. Confirme com ela antes de lançar.`;
}

/** Alerta ao dono quando a IA disse "pedido confirmado" e o sistema não salvou. */
export function formatOrderMismatchAlert(customerPhone: string, customerName: string | null, reason: string, chatUrl: string | null): string {
    return [
        '⚠️ *PEDIDO NÃO REGISTRADO — CONFIRA*',
        '',
        'A IA disse à cliente que o pedido foi confirmado, mas o sistema não salvou o pedido.',
        `❓ *Motivo:* ${reason}`,
        `👤 *Cliente:* ${customerName || 'Não informado'}`,
        `📱 *WhatsApp:* ${customerPhone}`,
        '',
        'Abra a conversa no CRM e confira antes que a cliente fique esperando.',
        chatUrl ? `🔗 ${chatUrl}` : null,
    ].filter(l => l !== null).join('\n');
}

/** O pedido pode virar venda: dados completos e cliente confirmou o resumo. */
export function isOrderReady(o: OrderData | null, variations: VariationOptions = {}): boolean {
    return !!o && o.cliente_confirmou && missingOrderFields(o, variations).length === 0;
}

/**
 * Decide se foi com promoção. Se a ficha tem preço promocional, compara o
 * valor por unidade com ele; senão, confia no que o extrator leu da conversa.
 */
export function detectPromo(o: OrderData, promoPrice: number | null | undefined, regularPrice: number | null | undefined): boolean {
    if (o.valor_total && promoPrice && regularPrice && promoPrice < regularPrice) {
        const unit = o.valor_total / (o.quantidade || 1);
        if (Math.abs(unit - promoPrice) < 0.01) return true;
        if (Math.abs(unit - regularPrice) < 0.01) return false;
    }
    return o.usou_promocao;
}

export function formatAddress(o: Pick<OrderData, 'rua' | 'numero' | 'complemento' | 'bairro' | 'cidade' | 'estado' | 'cep'>): string {
    const linha1 = [o.rua, o.numero].filter(Boolean).join(', ') + (o.complemento ? ` (${o.complemento})` : '');
    const cidade = [o.cidade, o.estado].filter(Boolean).join('/');
    return [linha1, o.bairro, cidade, o.cep ? `CEP ${o.cep}` : null].filter(Boolean).join(' — ');
}

/** Texto do aviso de venda que vai para o WhatsApp do dono. */
export function formatSaleNotification(o: OrderData, customerPhone: string, usedPromo: boolean, ordersUrl: string | null): string {
    const valor = formatBRL(o.valor_total);
    const lines = [
        '🎯 *NOVA VENDA CONFIRMADA!*',
        '',
        `📦 *Produto:* ${o.produto || 'Não identificado'}${o.variacao ? ` — ${o.variacao}` : ''}`,
        `🔢 *Quantidade:* ${o.quantidade}`,
        `💰 *Valor combinado:* ${valor || '⚠️ não identificado, confira a conversa'}${valor ? (usedPromo ? ' (com promoção)' : ' (preço normal)') : ''}`,
        '💳 *Pagamento:* na entrega',
        '',
        `👤 *Cliente:* ${o.nome || 'Não informado'}`,
        `📱 *WhatsApp:* ${customerPhone}`,
        o.cpf ? `🪪 *CPF:* ${o.cpf}` : null,
        `📍 *Endereço:* ${formatAddress(o)}`,
        o.ponto_referencia ? `🧭 *Referência:* ${o.ponto_referencia}` : null,
        o.preferencia_entrega ? `🗓️ *Preferência de entrega:* ${o.preferencia_entrega}` : null,
        o.observacoes ? `📝 *Obs.:* ${o.observacoes}` : null,
        '',
        '➡️ Lance este pedido na Logzz e marque como "Lançado".',
        ordersUrl ? `🔗 ${ordersUrl}` : null,
    ];
    return lines.filter(l => l !== null).join('\n');
}
