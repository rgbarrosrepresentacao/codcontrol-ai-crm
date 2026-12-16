/**
 * Detector de crise: cliente falando em Procon, Reclame Aqui, advogado, polícia, denúncia ou
 * expor a loja (sempre), ou em golpe, fraude, dinheiro de volta (só quando ela já tem pedido;
 * antes da compra, "é golpe?" é dúvida normal de quem compra na entrega).
 *
 * O dono é avisado na hora, a IA responde uma vez com calma (sem vender) e pausa a conversa.
 * Funções puras aqui; o orquestrador só chama.
 */

export interface CrisisHit {
    /** Motivo curto para o aviso: "falou em Procon". */
    reason: string;
    /** true = ameaça de reclamação ou processo; false = reclamação forte de quem já comprou. */
    strong: boolean;
}

function fold(s: string): string {
    return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ');
}

const STRONG: [RegExp, string][] = [
    [/\bprocon\b/, 'falou em Procon'],
    [/\breclame ?aqui\b|\breclameaqui\b/, 'falou em Reclame Aqui'],
    [/\bconsumidor\.?gov\b/, 'falou em consumidor.gov'],
    [/\badvogad[oa]s?\b/, 'falou em advogado'],
    [/\bprocessar\b|\bprocesso contra\b|\bentrar na justica\b|\bna justica\b|\bjuizado\b|\bpequenas causas\b/, 'falou em processo ou justiça'],
    [/\bpolicia\b|\bdelegacia\b|\bboletim de ocorrencia\b|\bfazer (um )?b\.?o\b/, 'falou em polícia ou boletim de ocorrência'],
    [/\bdenunciar\b|\bdenuncia\b|\bdenunciando\b/, 'falou em denunciar'],
    [/\bexpor (voces|vcs|a loja|essa loja|a empresa|essa empresa)\b|\bvou expor\b|\bpostar nas redes\b|\bexpor nas redes\b/, 'ameaçou expor a loja nas redes'],
];

const AFTER_SALE: [RegExp, string][] = [
    [/\bgolpe\b|\bgolpistas?\b|\bfraude\b/, 'chamou de golpe'],
    [/\benganad[oa]s?\b|\bfui roubad[oa]\b|\bme roubaram\b|\blesad[oa]\b/, 'diz que foi enganada'],
    [/\bdinheiro de volta\b|\bdevolv\w* (o )?(meu )?dinheiro\b|\breembolso\b|\bestorno\b/, 'quer o dinheiro de volta'],
    [/\bpalhacada\b|\bfalta de respeito\b|\bdescaso\b|\bvergonha\b/, 'está muito irritada'],
];

export function detectCrisis(text: string | null | undefined, opts: { hasOrder: boolean }): CrisisHit | null {
    const t = fold(text || '');
    if (!t.trim()) return null;
    for (const [re, reason] of STRONG) if (re.test(t)) return { reason, strong: true };
    if (opts.hasOrder) for (const [re, reason] of AFTER_SALE) if (re.test(t)) return { reason, strong: false };
    return null;
}

/** O que a IA faz na resposta (vai no contexto da conversa). */
export function crisisContext(hit: CrisisHit): string {
    return [
        `[CLIENTE INSATISFEITA — PRIORIDADE MÁXIMA] Ela ${hit.reason}.`,
        '- Nesta resposta: não venda, não ofereça nada, não discuta e não se defenda.',
        '- Não prometa reembolso, troca, prazo nem solução que não esteja na ficha.',
        '- Acolha em 1 ou 2 frases: peça desculpas pelo transtorno e diga que uma pessoa da equipe vai cuidar disso pessoalmente, agora, por aqui mesmo.',
        '- Termine com [CHAMAR_PESSOA: crise]. Depois desta mensagem uma pessoa assume a conversa.',
    ].join('\n');
}

/** Aviso ao dono no WhatsApp. */
export function crisisAlertText(o: {
    hit: CrisisHit;
    name: string | null;
    phone: string;
    message: string;
    hasOrder: boolean;
    aiWillAnswer: boolean;
    chatUrl: string | null;
}): string {
    const said = o.message.replace(/\s+/g, ' ').trim().slice(0, 300);
    return [
        '🚨 *Alerta de crise*',
        '',
        `👤 *Cliente:* ${o.name?.trim() || 'Não informado'}`,
        `📱 *WhatsApp:* ${o.phone}`,
        said ? `💬 *Ela disse:* "${said}"` : null,
        `⚠️ *Motivo:* ${o.hit.reason}`,
        `📦 *Tem pedido:* ${o.hasOrder ? 'sim' : 'não'}`,
        o.chatUrl ? `🔗 ${o.chatUrl}` : null,
        '',
        o.aiWillAnswer
            ? 'A IA vai responder uma vez com calma, pedir desculpas e parar nesta conversa. Responda você pelo chat do CRM o quanto antes.'
            : 'A IA está pausada nesta conversa. Responda você pelo chat do CRM o quanto antes.',
    ].filter((l): l is string => l !== null).join('\n');
}

const REPEAT_MS = 6 * 60 * 60 * 1000;
const alerted = new Map<string, number>();

/** Um aviso de crise por cliente a cada 6 horas (o resto da conversa o dono já está vendo). */
export function crisisAlertedRecently(contactId: string, now: number = Date.now()): boolean {
    for (const [k, at] of alerted) if (now - at > REPEAT_MS) alerted.delete(k);
    if (alerted.has(contactId)) return true;
    alerted.set(contactId, now);
    return false;
}
