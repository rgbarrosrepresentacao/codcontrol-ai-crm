/**
 * Chamada única ao ChatGPT para todo o CRM.
 *
 * Modelo principal: gpt-6-luna (o gpt-4o-mini é desligado pela OpenAI em
 * 14/01/2027). Ele é um modelo que "pensa"; usamos reasoning_effort "none"
 * para responder rápido no WhatsApp.
 *
 * Plano B automático: se a OpenAI recusar o pedido (erro 400/404 — modelo
 * indisponível na conta ou parâmetro não aceito), tenta de novo sem
 * "temperature" e, se ainda falhar, usa o gpt-4o-mini como antes. Cada troca
 * aparece no log como [MODEL_FALLBACK]. Para voltar ao modelo antigo sem
 * publicar código: variável OPENAI_CHAT_MODEL=gpt-4o-mini no servidor.
 */

export const LEGACY_CHAT_MODEL = 'gpt-4o-mini';
export const DEFAULT_CHAT_MODEL = 'gpt-6-luna';

export function chatModel(): string {
    return (process.env.OPENAI_CHAT_MODEL || '').trim() || DEFAULT_CHAT_MODEL;
}

export type ReasoningEffort = 'none' | 'low' | 'medium' | 'high';

export interface ChatRequest {
    messages: Array<Record<string, unknown>>;
    temperature?: number;
    maxTokens?: number;
    /** Resposta em JSON (response_format json_object). */
    json?: boolean;
    /** Quanto o modelo "pensa" antes de responder (só modelos novos). Padrão: none. */
    effort?: ReasoningEffort;
    /** Ferramentas que o modelo pode chamar (formato "function" da OpenAI). */
    tools?: Array<Record<string, unknown>>;
}

/** Modelos antigos (gpt-4o, gpt-4.1...) usam max_tokens/temperature e não têm reasoning_effort. */
export function isLegacyModel(model: string): boolean {
    return /^gpt-4/.test(model);
}

export function buildChatBody(req: ChatRequest, model: string, opts: { withTemperature?: boolean } = {}): Record<string, unknown> {
    const body: Record<string, unknown> = { model, messages: req.messages };
    const withTemperature = opts.withTemperature ?? true;
    if (isLegacyModel(model)) {
        if (req.temperature !== undefined) body.temperature = req.temperature;
        if (req.maxTokens !== undefined) body.max_tokens = req.maxTokens;
    } else {
        const effort = req.effort ?? 'none';
        body.reasoning_effort = effort;
        // Temperatura só vale sem raciocínio; com raciocínio a OpenAI recusa.
        if (withTemperature && effort === 'none' && req.temperature !== undefined) body.temperature = req.temperature;
        if (req.maxTokens !== undefined) body.max_completion_tokens = req.maxTokens;
    }
    if (req.json) body.response_format = { type: 'json_object' };
    if (req.tools?.length) body.tools = req.tools;
    return body;
}

const URL = 'https://api.openai.com/v1/chat/completions';

async function post(body: Record<string, unknown>, openaiKey: string, timeoutMs: number): Promise<Response> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    try {
        return await fetch(URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${openaiKey}` },
            body: JSON.stringify(body),
            signal: controller.signal,
        });
    } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') {
            console.error(`[OPENAI_TIMEOUT] Request to ${URL} timed out after ${timeoutMs}ms`);
            throw new Error('OPENAI_TIMEOUT');
        }
        throw error;
    } finally {
        clearTimeout(timeoutId);
    }
}

/**
 * Medidor dos créditos de IA: lê o "usage" de uma cópia da resposta e registra o
 * gasto (sem atrasar nem atrapalhar quem chamou). Import tardio evita ciclo de módulos.
 */
function meter(res: Response, openaiKey: string): Response {
    if (!res.ok) return res;
    res.clone().json().then(async (j: any) => {
        const [{ recordAiUsage }, { chatCostUsd }] = await Promise.all([import('@/services/ai-credits/wallet'), import('@/services/ai-credits/pricing')]);
        await recordAiUsage(openaiKey, {
            kind: 'chat', model: j?.model ?? null,
            inputTokens: j?.usage?.prompt_tokens, cachedTokens: j?.usage?.prompt_tokens_details?.cached_tokens, outputTokens: j?.usage?.completion_tokens,
            costUsd: chatCostUsd(j?.model, j?.usage),
        });
    }).catch(() => { /* medidor nunca atrapalha o atendimento */ });
    return res;
}

/** Erro que indica modelo/parâmetro recusado (vale tentar o plano B). Chave errada e cota não. */
const isRejected = (status: number) => status === 400 || status === 404;

/**
 * Faz a chamada e devolve a Response da OpenAI (o chamador confere o status e lê o JSON).
 */
export async function chatCompletion(openaiKey: string, req: ChatRequest, timeoutMs: number): Promise<Response> {
    const model = chatModel();
    const first = await post(buildChatBody(req, model), openaiKey, timeoutMs);
    if (!isRejected(first.status) || isLegacyModel(model)) return meter(first, openaiKey);

    let reason = (await first.text()).slice(0, 300);
    if (req.temperature !== undefined) {
        console.warn(`[MODEL_FALLBACK] ${model} recusou o pedido (${first.status}); tentando sem temperature. Motivo: ${reason}`);
        const second = await post(buildChatBody(req, model, { withTemperature: false }), openaiKey, timeoutMs);
        if (!isRejected(second.status)) return meter(second, openaiKey);
        reason = (await second.text()).slice(0, 300);
    }
    console.error(`[MODEL_FALLBACK] ${model} indisponível (${first.status}); usando ${LEGACY_CHAT_MODEL}. Motivo: ${reason}`);
    return meter(await post(buildChatBody(req, LEGACY_CHAT_MODEL), openaiKey, timeoutMs), openaiKey);
}
