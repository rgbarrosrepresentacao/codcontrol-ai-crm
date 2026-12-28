/**
 * Pacote 2 — Dados do pedido (funções puras, testáveis).
 * A IA só fecha a venda com os dados de entrega completos e depois que a
 * cliente confirma o resumo do pedido.
 */

import { formatBRL, parseBRL, matchesOption, findOption } from '@/services/whatsapp/product-sheet';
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
    /** WhatsApp informado pela cliente: só no Direct do Instagram, que não informa o número. */
    telefone?: string | null;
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
/** Só um WhatsApp com DDD vale (com 55 na frente, como os demais pedidos). */
function whatsappDigits(value: string | null): string | null {
    const d = (value || '').replace(/\D/g, '');
    if (d.length === 10 || d.length === 11) return `55${d}`;
    return d.startsWith('55') && (d.length === 12 || d.length === 13) ? d : null;
}

export function normalizeOrderData(raw: unknown): OrderData | null {
    if (!raw || typeof raw !== 'object') return null;
    const r = raw as Record<string, unknown>;
    const qty = Number.parseInt(String(r.quantidade ?? '1'), 10);
    const valor = typeof r.valor_total === 'number' ? r.valor_total : parseBRL(str(r.valor_total));
    const cepDigits = (str(r.cep) || '').replace(/\D/g, '');
    const telefone = whatsappDigits(str(r.telefone));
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
        ...(telefone ? { telefone } : {}),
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

/** "Do meu jeito": o que mais pedir é o dono quem diz (vai no resumo); o sistema só exige nome e produto. */
export interface OwnWay { ownWay?: boolean }

/** Lista (em português) o que falta para o pedido poder ser lançado. */
/** Opções cadastradas na ficha (tamanhos/cores). Vazio = produto sem variação. */
export interface VariationOptions { sizes?: string[]; colors?: string[] }

export function missingOrderFields(o: OrderData | null, variations: VariationOptions = {}, options: OwnWay = {}): string[] {
    const sizes = variations.sizes || [];
    const colors = variations.colors || [];
    const required = options.ownWay ? REQUIRED.filter(r => r.key === 'nome' || r.key === 'produto') : REQUIRED;
    if (!o) {
        return [
            ...required.map(r => r.label),
            ...(sizes.length ? ['tamanho'] : []),
            ...(colors.length ? ['cor'] : []),
        ];
    }
    const missing = required.filter(r => !o[r.key]).map(r => r.label);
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

/**
 * "Do meu jeito": o sistema só exige nome e produto, então só vale como resumo o que tem os campos.
 * Uma frase como "falta a cidade para eu montar o resumo do pedido" não pode registrar o pedido.
 */
export function isFullSummary(text: string | null | undefined): boolean {
    return isOrderSummary(text) && summaryLines(text as string).some(l => /^produto\b/.test(foldText(l)));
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
export function hasRecentOrderSummary(history: Array<{ role: string; content: string | null }>, lookback = SUMMARY_LOOKBACK, isSummary = isOrderSummary): boolean {
    return history.slice(-lookback).some(m => m.role === 'assistant' && isSummary(m.content));
}

type ChatMessage = { role: string; content: string | null };

/** Texto sem acento, minúsculo, só letras, números e espaço. */
function plain(text: string | null | undefined): string {
    return foldText(text || '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Palavras que indicam correção, dúvida ou mudança (não é um "sim" limpo). */
const CORRECTION_WORDS = /\b(?:mas|porem|so que|troc\w*|mud\w*|errad\w*|erro|corrig\w*|na verdade|nao|falt\w*|outr[oa]s?|alter\w*|cancel\w*|desist\w*|espera|perai|calma)\b/;
/** Começos de resposta que valem como "sim". */
const YES_START = /^(?:si+m+|s{1,3}|pode\w*|confirm\w*|isso|certo|certinho|corret\w*|exat\w*|ok+|okay|oki|blz|beleza|fechad\w*|fechou|fecha|perfeit\w*|aham|uhum|claro|positivo|quero|eu quero|manda|bora|vamos?|show|otimo|top|e (?:isso|esse|essa|sim)|tudo (?:certo|certinho|correto|ok|perfeito|bem)|ta (?:certo|certinho|correto|bom|otimo|perfeito)|esta (?:certo|certinho|correto|tudo certo|tudo certinho|perfeito|otimo|bom)|com certeza)\b/;
/** Cortesia que não muda nada no pedido ("obrigada", "bom dia", "kkk"). */
const COURTESY_START = /^(?:obrigad\w*|brigad\w*|obg|valeu|vlw|grat[ao]|gratidao|amem|deus|bom dia|boa tarde|boa noite|oi+|ola|kk+|rs+|haha\w*|hehe\w*)\b/;

/** Termina com "?" (mesmo com emoji depois): é pergunta, não confirmação. */
const isQuestion = (raw: string) => /\?[\s\p{Extended_Pictographic}️‍]*$/u.test(raw);

/** A mensagem é um "sim" limpo (sem dado novo, correção ou dúvida)? */
export function isCleanYes(text: string | null | undefined): boolean {
    const raw = (text || '').trim();
    if (!raw) return false;
    // Só emoji de concordância (👍 ✅ 👌).
    if (!/[\p{L}\p{N}]/u.test(raw)) return /[👍✅👌✔☑]/u.test(raw);
    if (isQuestion(raw)) return false; // pergunta ("Tudo bem?") não é confirmação
    const t = plain(raw);
    if (!t || /\d/.test(t)) return false;          // número = dado novo (CEP, número da casa...)
    if (t.split(' ').length > 8) return false;     // mensagem longa = dado novo ou dúvida
    if (CORRECTION_WORDS.test(t)) return false;
    return YES_START.test(t);
}

/** Mensagem que não muda nada no pedido: "obrigada", "bom dia", só emoji. */
export function isCourtesy(text: string | null | undefined): boolean {
    const raw = (text || '').trim();
    if (!raw) return true;
    if (isQuestion(raw)) return false;
    if (!/[\p{L}\p{N}]/u.test(raw)) return true;
    const t = plain(raw);
    return !/\d/.test(t) && t.split(' ').length <= 6 && !CORRECTION_WORDS.test(t) && COURTESY_START.test(t);
}

/** A IA pediu para confirmar o pedido ("Posso confirmar seu pedido?"). */
const ASK_CONFIRM = /(?:posso|podemos|quer que eu|vamos|devo) confirm|confirm\w* (?:o |seu )?pedido/;

/**
 * Situação da confirmação do pedido nesta mensagem:
 * - 'none': não há resumo esperando resposta;
 * - 'confirmed': a IA pediu a confirmação (resumo ou "posso confirmar?") e a
 *   cliente respondeu um "sim" limpo, sem correção;
 * - 'not_confirmed': há resumo aberto, mas a mensagem não é um "sim" claro
 *   (dado novo, correção, dúvida). Ex.: "Meu nome é Maria" NÃO é confirmação.
 */
export type ConfirmationState = 'none' | 'confirmed' | 'not_confirmed';

/** Posição do último "Resumo do pedido" da IA no histórico (-1 se não houver). */
function lastSummaryIndex(history: ChatMessage[], isSummary = isOrderSummary): number {
    for (let i = history.length - 1; i >= 0; i--) {
        if (history[i].role === 'assistant' && isSummary(history[i].content)) return i;
    }
    return -1;
}

export function confirmationState(history: ChatMessage[], options: OwnWay = {}): ConfirmationState {
    const isSummary = options.ownWay ? isFullSummary : isOrderSummary;
    if (!hasRecentOrderSummary(history, SUMMARY_LOOKBACK, isSummary)) return 'none';
    // Resumo já fechado: depois dele a IA já disse que o pedido foi confirmado
    // (ex.: no dia seguinte a cliente pergunta "quando chega?").
    if (history.slice(lastSummaryIndex(history, isSummary) + 1).some(m => m.role === 'assistant' && claimsOrderConfirmed(m.content))) return 'none';
    let i = history.length - 1;
    const clientTurn: string[] = [];
    while (i >= 0 && history[i].role === 'user') { clientTurn.unshift(history[i].content || ''); i--; }
    if (!clientTurn.length) return 'none';
    const aiTurn: string[] = [];
    while (i >= 0 && history[i].role === 'assistant') { aiTurn.unshift(history[i].content || ''); i--; }
    // A última fala da IA não pediu confirmação: a cliente não está respondendo ao resumo.
    const askedToConfirm = aiTurn.some(t => isSummary(t) || (t.includes('?') && ASK_CONFIRM.test(plain(t))));
    if (!askedToConfirm) return 'none';
    // Todas as mensagens dela desde a pergunta são "sim" ou cortesia ("Sim" + "obrigada").
    const onlyYes = clientTurn.every(m => isCleanYes(m) || isCourtesy(m));
    return onlyYes && clientTurn.some(isCleanYes) ? 'confirmed' : 'not_confirmed';
}

/** Resultado da trava do pedido (roda antes da IA responder). */
export type OrderGateResult =
    | { status: 'created' | 'already'; order: OrderData | null }
    | { status: 'missing'; order: OrderData | null; missing: string[] }
    | { status: 'blocked' | 'error'; reason: string };

/** O que a IA precisa saber sobre o pedido antes de responder. */
export function orderGateContext(state: ConfirmationState, gate: OrderGateResult | null, options: OwnWay = {}): string {
    if (state === 'not_confirmed') {
        return '[PEDIDO AINDA NÃO REGISTRADO] A última mensagem da cliente não é um "sim" claro ao resumo (trouxe dado novo, correção ou dúvida). NÃO diga que o pedido foi confirmado. Responda o que ela disse; se ela mudou ou completou algum dado, mande o "Resumo do pedido" de novo já corrigido e pergunte se pode confirmar.';
    }
    if (state !== 'confirmed' || !gate) return '';
    switch (gate.status) {
        case 'created':
        case 'already': {
            const o = gate.order;
            const what = o ? ` (${[o.produto, o.variacao].filter(Boolean).join(' — ')}${o.valor_total ? `, ${formatBRL(o.valor_total)}` : ''})` : '';
            if (options.ownWay) return `[PEDIDO REGISTRADO] O pedido da cliente foi registrado no sistema${what}: ele ESTÁ confirmado. Agradeça, diga a ela que o pedido está confirmado e explique o pagamento e o prazo exatamente como o dono escreveu (não invente o que ele não escreveu). Não mande o resumo de novo.`;
            return `[PEDIDO REGISTRADO] O pedido da cliente foi registrado no sistema${what}. Agradeça, diga que o pedido está confirmado, que ela paga quando receber e informe o prazo de entrega da ficha. Não mande o resumo de novo.`;
        }
        case 'missing':
            return `[PEDIDO NÃO REGISTRADO] A cliente disse sim, mas o pedido ainda não pode ser registrado porque falta: ${gate.missing.join(', ')}. NÃO diga que o pedido foi confirmado. Peça só o que falta, de forma natural, e depois mande o "Resumo do pedido" completo de novo.`;
        case 'blocked':
            return '[PEDIDO NÃO REGISTRADO] NÃO diga que o pedido foi confirmado. Agradeça, diga que anotou os dados dela e que a confirmação final vai ser feita por uma pessoa da equipe aqui mesmo no WhatsApp.';
        case 'error':
            if (options.ownWay) return '[PEDIDO EM REGISTRO] A cliente confirmou. Agradeça e diga que o pedido foi anotado. Não mande o resumo de novo.';
            return '[PEDIDO EM REGISTRO] A cliente confirmou. Agradeça, diga que o pedido foi anotado e que ela paga quando receber. Não mande o resumo de novo.';
    }
}

/** Instrução para a IA refazer a resposta que disse "confirmado" sem pedido registrado. */
export const FALSE_CONFIRMATION_INSTRUCTION = '⚠️ [CONFERÊNCIA] O pedido desta cliente AINDA NÃO está registrado no sistema. NÃO diga que o pedido foi confirmado, registrado ou anotado. Siga a instrução sobre o pedido que está acima (peça o que falta, ou mande o "Resumo do pedido" e pergunte se pode confirmar).';

/** Pedido de mudança ou cancelamento ("troca a cor", "quero cancelar"). */
const CHANGE_REQUEST = /\b(?:troc\w*|mud\w*|alter\w*|cancel\w*|desist\w*|errad\w*|corrig\w*|nao quero mais|outr[oa] (?:cor|tamanho|endereco|numero|rua|cep|casa))\b/;

export function isChangeRequest(text: string | null | undefined): boolean {
    return CHANGE_REQUEST.test(plain(text));
}

/** O que a IA precisa saber quando a cliente já tem pedido registrado. */
export function buyerContext(history: ChatMessage[], changeRequested: boolean, options: OwnWay = {}): string {
    const told = history.slice(lastSummaryIndex(history) + 1).some(m => m.role === 'assistant' && claimsOrderConfirmed(m.content));
    return [
        '[PEDIDO REGISTRADO] Esta cliente já comprou: o pedido dela está registrado no sistema.',
        told ? '' : options.ownWay
            ? 'Ela ainda não foi avisada: diga que o pedido está confirmado e explique o pagamento e o prazo como o dono escreveu.'
            : 'Ela ainda não foi avisada: diga que o pedido está confirmado, que ela paga quando receber e o prazo de entrega da ficha.',
        'Não mande o resumo de novo nem peça os dados de novo.',
        changeRequested
            ? 'Se ela está pedindo para mudar ou cancelar algo do pedido, diga que anotou o pedido dela e que a equipe vai ajustar antes do envio (NÃO diga que já mudou e NÃO mande resumo novo). Se for só uma dúvida (ex.: como funciona a troca), responda com o que a ficha diz.'
            : '',
    ].filter(Boolean).join(' ');
}

/** Alerta ao dono: cliente que já comprou pediu mudança no pedido. */
export function formatChangeRequestAlert(customerPhone: string, customerName: string | null, message: string, chatUrl: string | null, options: OwnWay = {}): string {
    return [
        '✏️ *CLIENTE PEDIU MUDANÇA NO PEDIDO*',
        '',
        'Uma cliente que já tem pedido registrado mandou:',
        `💬 "${message.slice(0, 300)}"`,
        `👤 *Cliente:* ${customerName || 'Não informado'}`,
        `📱 *WhatsApp:* ${customerPhone}`,
        '',
        options.ownWay ? 'Confira a conversa e ajuste o pedido antes de enviar.' : 'Confira a conversa e ajuste o pedido antes de lançar na Logzz.',
        chatUrl ? `🔗 ${chatUrl}` : null,
    ].filter(l => l !== null).join('\n');
}

/** Linhas do resumo onde tamanho/cor NÃO são procurados ("Rosa" pode ser sobrenome). */
const SUMMARY_SKIP_LINES = /^(?:nome|endereco|referencia|valor|pagamento|quantidade|whatsapp|telefone)\b/;
/** Ordem em que a vendedora pede os dados: o que falta primeiro é pedido primeiro. */
const PROBLEM_ORDER = ['tamanho', 'cor', 'nome completo', 'endereço', 'número da casa', 'ponto de referência'];
const PLACEHOLDER_LABEL: Record<string, string> = {
    nome: 'nome completo',
    endereco: 'endereço (rua e número da casa)',
    referencia: 'ponto de referência',
};

/** Linhas do resumo a partir do título "Resumo do pedido", sem marcadores. */
function summaryLines(summary: string): string[] {
    const lines = summary.split('\n').map(l => l.replace(/^[\s•\-*·]+/, '').trim()).filter(Boolean);
    const start = lines.findIndex(l => isOrderSummary(l));
    return start > 0 ? lines.slice(start) : lines;
}

const problemRank = (p: string) => {
    const i = PROBLEM_ORDER.findIndex(k => p.startsWith(k));
    return i === -1 ? PROBLEM_ORDER.length : i;
};

/** O tamanho/cor escolhido é uma das opções da ficha? (produto sem opção: sempre sim) */
export function variationComplete(variation: string | null | undefined, opts: VariationOptions): boolean {
    const sizes = opts.sizes || [];
    const colors = opts.colors || [];
    return (!sizes.length || matchesOption(variation, sizes)) && (!colors.length || matchesOption(variation, colors));
}

/** Último "Resumo do pedido" enviado pela IA (o que a cliente confirma). */
export function lastOrderSummary(history: ChatMessage[], isSummary = isOrderSummary): string | null {
    for (let i = history.length - 1; i >= 0; i--) {
        if (history[i].role === 'assistant' && isSummary(history[i].content)) return history[i].content;
    }
    return null;
}

/** Tamanho/cor e valor total escritos no resumo que a cliente confirmou. */
export function summaryFacts(summary: string, opts: VariationOptions): { variation: string | null; total: number | null } {
    const sizes = opts.sizes || [];
    const colors = opts.colors || [];
    const lines = summaryLines(summary);
    const productText = lines.filter(l => !SUMMARY_SKIP_LINES.test(foldText(l))).join('\n');
    const size = sizes.length ? findOption(productText, sizes) : null;
    const color = colors.length ? findOption(productText, colors) : null;
    const complete = (!sizes.length || !!size) && (!colors.length || !!color);
    const variation = complete && (size || color) ? [size, color].filter(Boolean).join(', ') : null;
    const valueLine = lines.find(l => foldText(l).startsWith('valor'));
    const money = valueLine?.slice(valueLine.indexOf(':') + 1).match(/\d{1,3}(?:\.\d{3})*,\d{2}|\d+(?:[.,]\d{1,2})?/);
    const total = money ? parseBRL(money[0]) : null;
    return { variation, total: total && total > 0 ? total : null };
}

/**
 * Confere o "Resumo do pedido" antes de ele sair para a cliente. Devolve o
 * que falta (vazio = pode enviar): campo do modelo não preenchido ("[seu nome
 * completo]"), tamanho/cor da ficha, nome que a cliente não disse, número da
 * casa e ponto de referência que nunca foi perguntado.
 */
export function summaryProblems(summary: string, opts: { sizes?: string[]; colors?: string[]; history: ChatMessage[] }): string[] {
    const sizes = opts.sizes || [];
    const colors = opts.colors || [];
    const problems: string[] = [];
    const lines = summaryLines(summary);
    const field = (name: string) => lines.find(l => foldText(l).startsWith(name));
    const valueOf = (line: string | undefined) => (line ? line.slice(line.indexOf(':') + 1).trim() : '');

    // 1. Campo do modelo que ficou sem preencher: "[seu nome completo]".
    //    Tamanho/cor entre colchetes na linha do produto são conferidos no passo 2.
    for (const l of lines) {
        if (!/\[[^\]\n]{2,60}\]/.test(l)) continue;
        const key = foldText(l.split(':')[0]).replace(/[^a-z ]/g, '').trim();
        if (key === 'produto' && (sizes.length || colors.length)) continue;
        problems.push(PLACEHOLDER_LABEL[key] || key || 'dados em branco');
    }
    // 2. Tamanho e cor (fora das linhas de nome/endereço/referência, onde "Rosa" pode ser sobrenome).
    const productText = lines.filter(l => !SUMMARY_SKIP_LINES.test(foldText(l))).join('\n');
    if (sizes.length && !matchesOption(productText, sizes)) problems.push(`tamanho (${sizes.join(', ')})`);
    if (colors.length && !matchesOption(productText, colors)) problems.push(`cor (${colors.join(', ')})`);
    // 3. Nome: precisa ter sido dito pela cliente (não vale o nome do perfil do WhatsApp).
    const name = valueOf(field('nome'));
    if (name && !/\[/.test(name)) {
        const first = foldText(name).replace(/[^a-z ]/g, ' ').trim().split(/\s+/)[0] || '';
        const said = opts.history.some(m => m.role === 'user' && foldText(m.content || '').includes(first));
        if (first.length >= 2 && !said) problems.push('nome completo');
    }
    // 4. Número da casa no endereço (sem contar o CEP).
    const address = field('endereco');
    if (address) {
        const noCep = foldText(valueOf(address)).replace(/cep.*$/, '');
        if (!/\d/.test(noCep) && !/s\/?n\b|sem numero/.test(noCep)) problems.push('número da casa');
    }
    // 5. "Sem referência" sem nunca ter perguntado.
    const ref = field('referencia');
    if (ref && /sem referencia/.test(foldText(ref))) {
        const asked = opts.history.some(m => !isOrderSummary(m.content) && /referenc/.test(foldText(m.content || '')));
        if (!asked) problems.push('ponto de referência');
    }
    return [...new Set(problems)].sort((a, b) => problemRank(a) - problemRank(b));
}

/** Instrução para a IA refazer a resposta quando o resumo saiu incompleto. */
export function summaryRetryInstruction(problems: string[]): string {
    return `⚠️ [CONFERÊNCIA DO RESUMO] Você ia mandar o "Resumo do pedido", mas falta: ${problems.join(', ')}. Se a cliente JÁ disse esses dados na conversa, mande o resumo completo usando o que ela disse. Se ela ainda NÃO disse, NÃO mande o resumo agora: pergunte de forma natural só o que falta (no máximo 2 coisas). Nunca escreva campos entre colchetes.`;
}

/**
 * Pergunta pronta (último recurso) quando a IA insiste no erro. Pede no máximo
 * 2 dados, na ordem da venda. Devolve null se nada da lista dá para perguntar.
 */
export function missingDataQuestion(problems: string[]): string | null {
    const parts = [...problems].sort((a, b) => problemRank(a) - problemRank(b)).map(p => {
        if (p.startsWith('tamanho')) return `qual tamanho você quer ${p.slice('tamanho'.length).trim()}`.trim();
        if (p.startsWith('cor')) return `qual cor você prefere ${p.slice('cor'.length).trim()}`.trim();
        if (p.startsWith('nome')) return 'seu nome completo';
        if (p === 'endereço (rua e número da casa)') return 'o nome da sua rua e o número da casa';
        if (p === 'número da casa') return 'o número da sua casa';
        if (p === 'ponto de referência') return 'um ponto de referência perto da sua casa (mercado, escola, igreja...)';
        if (p === 'rua') return 'o nome da sua rua';
        if (p === 'bairro') return 'o seu bairro';
        if (p === 'cidade') return 'a sua cidade';
        if (p === 'CEP' || p.startsWith('CEP')) return 'o seu CEP certinho';
        return null;
    }).filter((x): x is string => !!x).slice(0, 2);
    if (!parts.length) return null;
    return `Antes de eu fechar seu pedido, me diz só ${parts.join(' e ')}? 😊`;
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

/** Alerta ao dono quando a cliente confirmou (ou a IA disse "confirmado") e o sistema não salvou. */
export function formatOrderMismatchAlert(customerPhone: string, customerName: string | null, reason: string, chatUrl: string | null, aiClaimed = true): string {
    return [
        '⚠️ *PEDIDO NÃO REGISTRADO — CONFIRA*',
        '',
        aiClaimed
            ? 'A IA disse à cliente que o pedido foi confirmado, mas o sistema não salvou o pedido.'
            : 'A cliente confirmou o pedido, mas o sistema não conseguiu salvar.',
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

/** A forma de pagamento escrita no resumo que a cliente confirmou. */
export function summaryPayment(summary: string | null | undefined): string | null {
    if (!summary) return null;
    const line = summaryLines(summary).find(l => foldText(l).startsWith('pagamento'));
    const value = line?.slice(line.indexOf(':') + 1).replace(/\*/g, '').trim();
    return value || null;
}

/** Texto do aviso de venda que vai para o WhatsApp do dono. */
export function formatSaleNotification(o: OrderData, customerPhone: string, usedPromo: boolean, ordersUrl: string | null, options: OwnWay & { payment?: string | null } = {}): string {
    const valor = formatBRL(o.valor_total);
    const lines = [
        '🎯 *NOVA VENDA CONFIRMADA!*',
        '',
        `📦 *Produto:* ${o.produto || 'Não identificado'}${o.variacao ? ` — ${o.variacao}` : ''}`,
        `🔢 *Quantidade:* ${o.quantidade}`,
        `💰 *Valor combinado:* ${valor || '⚠️ não identificado, confira a conversa'}${valor ? (usedPromo ? ' (com promoção)' : ' (preço normal)') : ''}`,
        options.ownWay ? `💳 *Pagamento:* ${options.payment || 'como combinado na conversa'}` : '💳 *Pagamento:* na entrega',
        '',
        `👤 *Cliente:* ${o.nome || 'Não informado'}`,
        `📱 *WhatsApp:* ${customerPhone}`,
        o.cpf ? `🪪 *CPF:* ${o.cpf}` : null,
        options.ownWay && !formatAddress(o) ? null : `📍 *Endereço:* ${formatAddress(o)}`,
        o.ponto_referencia ? `🧭 *Referência:* ${o.ponto_referencia}` : null,
        o.preferencia_entrega ? `🗓️ *Preferência de entrega:* ${o.preferencia_entrega}` : null,
        o.observacoes ? `📝 *Obs.:* ${o.observacoes}` : null,
        '',
        options.ownWay ? '➡️ Separe o pedido e, depois de enviar, marque como "Enviado" em Pedidos.' : '➡️ Lance este pedido na Logzz e marque como "Lançado".',
        ordersUrl ? `🔗 ${ordersUrl}` : null,
    ];
    return lines.filter(l => l !== null).join('\n');
}
