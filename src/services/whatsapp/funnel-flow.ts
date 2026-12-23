/**
 * Regras do funil sem banco nem rede (testáveis): caminho entre os blocos, esperas,
 * conteúdo de cada bloco e leitura rápida da resposta da cliente.
 */

export interface FlowStep {
    id: string;
    node_type?: string | null;
    type?: string | null;
    order_index?: number | null;
    content?: string | null;
    caption?: string | null;
    delay_seconds?: number | null;
    wait_for_reply?: boolean | null;
    node_data?: Record<string, unknown> | null;
}

export interface FlowEdge {
    source_node_id: string;
    target_node_id: string;
    source_handle?: string | null;
}

export const stepType = (step: FlowStep): string => step.node_type || step.type || 'text';

/**
 * Próximo bloco. "Sim"/"Não" só seguem a própria ligação. A ordem da lista só vale
 * para funis antigos, salvos sem nenhuma ligação (senão o fim de um caminho
 * "cairia" no começo do outro).
 */
export function nextStepId(steps: FlowStep[], edges: FlowEdge[], currentId: string, handle = 'default'): string | null {
    if (!edges.length) {
        const current = steps.find(s => s.id === currentId);
        if (!current) return null;
        return steps.find(s => s.order_index === (current.order_index || 0) + 1)?.id ?? null;
    }
    const out = edges.filter(e => e.source_node_id === currentId);
    const named = (h: string) => out.find(e => (e.source_handle || 'default').toLowerCase() === h)?.target_node_id ?? null;
    if (handle === 'yes' || handle === 'no') return named(handle);
    return named('default') ?? out[0]?.target_node_id ?? null;
}

/** Até aqui a espera acontece na hora; acima disso fica agendada no banco. */
export const INLINE_WAIT_SECONDS = 90;
export const MAX_WAIT_SECONDS = 23 * 3600;

export function waitSeconds(step: FlowStep): number {
    const value = Number(step.delay_seconds ?? step.node_data?.delay_seconds ?? 0);
    if (!Number.isFinite(value) || value <= 0) return 0;
    return Math.min(Math.round(value), MAX_WAIT_SECONDS);
}

/** Tempo mostrando "gravando áudio...", parecido com a duração do áudio (2 a 12 s). */
export function recordingDelayMs(seconds?: number): number {
    const value = Number(seconds);
    const ms = Number.isFinite(value) && value > 0 ? value * 1000 : 4000;
    return Math.min(Math.max(Math.round(ms), 2000), 12000);
}

/** Tempo mostrando "digitando..." antes de um texto (1 a 4 s). */
export function typingDelayMs(text: string): number {
    return Math.min(Math.max((text || '').length * 30, 1000), 4000);
}

const str = (value: unknown): string => (typeof value === 'string' ? value : '');

export function stepContent(step: FlowStep): string {
    return (step.content || str(step.node_data?.content) || str(step.node_data?.url) || '').trim();
}

export function stepCaption(step: FlowStep): string {
    return (step.caption || str(step.node_data?.caption) || '').trim();
}

/** Bloco de link: o texto e o endereço vão juntos. */
export function linkMessage(step: FlowStep): string {
    const text = stepCaption(step);
    const url = stepContent(step);
    if (!url || text.includes(url)) return text || url;
    return text ? `${text}\n${url}` : url;
}

/** O que o bloco manda, em palavras (para o histórico da IA). */
export function describeStep(step: FlowStep): string {
    const type = stepType(step);
    const caption = stepCaption(step);
    if (type === 'audio') {
        const said = str(step.node_data?.transcript).trim();
        return said ? `[Áudio] ${said}` : '[Áudio gravado]';
    }
    if (type === 'image') return caption ? `[Foto] ${caption}` : '[Foto]';
    if (type === 'video') return caption ? `[Vídeo] ${caption}` : '[Vídeo]';
    if (type === 'action') return linkMessage(step);
    if (type === 'condition') return str(step.node_data?.condition_label);
    return stepContent(step);
}

/** Resumo do que a cliente já recebeu, para a IA continuar sem repetir. */
export function funnelSummaryFrom(logs: { node_type?: string | null; action_executed?: string | null; customer_response?: string | null }[]): string | null {
    if (!logs.length) return null;
    const labels: Record<string, string> = { audio: 'um áudio', image: 'uma foto', video: 'um vídeo' };
    let summary = 'Resumo da interação automática (Funil):\n';
    for (const log of logs) {
        const text = (log.action_executed || '').trim();
        const isLink = /^https?:\/\/\S+$/.test(text); // registros antigos guardavam só o endereço do arquivo
        if (text && !isLink && log.node_type !== 'condition') summary += `- Recebeu: "${text.slice(0, 280)}"\n`;
        else if (log.node_type && labels[log.node_type]) summary += `- Recebeu ${labels[log.node_type]}.\n`;
        if (log.customer_response) summary += `  ↳ Cliente respondeu: "${log.customer_response.slice(0, 200)}"\n`;
    }
    return summary;
}

export type ReplyKind = 'seguir' | 'duvida' | 'comprar';

const plain = (text: string) => (text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

/**
 * Leitura rápida, sem IA, do que a cliente respondeu no meio do funil.
 * null = não dá para saber só pelas palavras (a IA classifica).
 */
export function quickReplyKind(text: string): ReplyKind | null {
    const t = plain(text).replace(/\p{Extended_Pictographic}|\uFE0F|\u200D|[\u{1F3FB}-\u{1F3FF}]/gu, '').trim();
    if (!t) return 'seguir'; // só emoji ou figurinha
    const refused = /\b(nao|nunca|nem)\s+(quero|vou|posso|tenho interesse)\b/.test(t);
    if (!refused) {
        if (/\b\d{5}-?\s?\d{3}\b/.test(t)) return 'comprar'; // mandou o CEP
        if (/\b(quero|vou|queria|gostaria de)\s+(comprar|levar|fechar|pedir|encomendar|fazer (o |um )?pedido)\b/.test(t)) return 'comprar';
        if (/\bcomo\s+(eu\s+)?(faco|faz)\s+(pra|para)\s+(comprar|pedir|fazer o pedido)\b/.test(t)) return 'comprar';
    }
    if (/^(sim|s|ss|ok|okay|pode|pode sim|pode mandar|claro|quero|quero sim|quero ver|manda|manda sim|vamos|bora|aham|uhum|isso|com certeza|oi|ola|bom dia|boa tarde|boa noite|obrigad[oa]|blz|beleza|tudo bem|ta|ta bom|certo|entendi)[\s!.,]*$/.test(t)) return 'seguir';
    return null;
}

/**
 * Qual funil vale para este número: o marcado para ele ganha do marcado para todos (instance_id vazio).
 * Funil marcado para outro número nunca entra.
 */
export function pickFunnel<T extends { instance_id?: string | null }>(funnels: T[] | null | undefined, instanceId: string): T | null {
    const list = funnels ?? [];
    return list.find(f => f.instance_id === instanceId) ?? list.find(f => !f.instance_id) ?? null;
}
