/**
 * Créditos de IA — contas puras (sem banco), testáveis.
 *
 * O saldo do cliente fica em "micro-reais" (1 real = 1.000.000), para cobrar
 * centavo por centavo sem arredondar cada resposta da Camila para cima.
 *
 * Custo de verdade (dólar, da OpenAI) → valor cobrado do cliente (reais):
 *   dólar × câmbio com folga (IOF, spread) × (1 + margem)
 * Câmbio e margem podem ser ajustados no servidor sem publicar código:
 *   AI_CREDIT_USD_BRL (padrão 6.0) e AI_CREDIT_MARGIN (padrão 0.30).
 */

export const MICROS_PER_REAL = 1_000_000

/** Preço por 1 milhão de tokens, em dólar. Conferir em https://openai.com/api/pricing antes de mudar. */
interface TokenPrice { input: number; cached: number; output: number }
const CHAT_PRICES: Array<[RegExp, TokenPrice]> = [
    [/^gpt-6-luna(?!-pro)/, { input: 0.10, cached: 0.01, output: 0.50 }],
    [/^gpt-5\.6-luna(?!-pro)/, { input: 0.20, cached: 0.02, output: 1.20 }],
    [/^gpt-4o-mini/, { input: 0.15, cached: 0.075, output: 0.60 }],
]
/** Modelo desconhecido: preço alto de propósito (melhor cobrar a mais do que dar prejuízo). */
const UNKNOWN_CHAT_PRICE: TokenPrice = { input: 2.5, cached: 1.25, output: 10 }

export function chatPrice(model: string | null | undefined): TokenPrice {
    const m = (model || '').toLowerCase()
    return CHAT_PRICES.find(([re]) => re.test(m))?.[1] ?? UNKNOWN_CHAT_PRICE
}

export interface ChatUsage {
    prompt_tokens?: number
    completion_tokens?: number
    prompt_tokens_details?: { cached_tokens?: number } | null
}

/** Custo em dólar de uma resposta do ChatGPT (o "usage" que a OpenAI devolve). */
export function chatCostUsd(model: string | null | undefined, usage: ChatUsage | null | undefined): number {
    if (!usage) return 0
    const p = chatPrice(model)
    const prompt = Math.max(0, usage.prompt_tokens || 0)
    const cached = Math.min(prompt, Math.max(0, usage.prompt_tokens_details?.cached_tokens || 0))
    const output = Math.max(0, usage.completion_tokens || 0)
    return ((prompt - cached) * p.input + cached * p.cached + output * p.output) / 1_000_000
}

/** Voz da Camila (texto → áudio) no gpt-audio-1.5: US$ por 1 milhão de tokens. */
const VOICE_PRICE = { textIn: 2.5, textOut: 10, audioOut: 64 }

export interface VoiceUsage {
    prompt_tokens?: number
    completion_tokens?: number
    completion_tokens_details?: { audio_tokens?: number } | null
}

/** Custo da voz pelo "usage" da OpenAI; sem ele, estimativa: ~15 letras e ~20 tokens de áudio por segundo. */
export function ttsCostUsd(chars: number, usage?: VoiceUsage | null): number {
    if (!usage?.completion_tokens) return ((Math.max(0, chars) / 15) * 20 * VOICE_PRICE.audioOut) / 1_000_000
    const audio = usage.completion_tokens_details?.audio_tokens || 0
    const text = Math.max(0, usage.completion_tokens - audio)
    return ((usage.prompt_tokens || 0) * VOICE_PRICE.textIn + text * VOICE_PRICE.textOut + audio * VOICE_PRICE.audioOut) / 1_000_000
}

/**
 * Áudio da cliente → texto (gpt-transcribe, US$ 0,0045 por minuto).
 * Sem a duração certa, estima pelo tamanho do arquivo (ogg/opus ≈ 2 KB por segundo).
 */
export function transcriptionCostUsd(bytes: number, seconds?: number | null): number {
    const s = seconds && seconds > 0 ? seconds : Math.max(1, Math.round(Math.max(0, bytes) / 2000))
    return (s / 60) * 0.0045
}

export interface CreditRates { usdBrl: number; margin: number }

export function creditRates(env: Record<string, string | undefined> = process.env): CreditRates {
    const usdBrl = Number(env.AI_CREDIT_USD_BRL)
    const margin = Number(env.AI_CREDIT_MARGIN)
    return {
        usdBrl: Number.isFinite(usdBrl) && usdBrl > 0 ? usdBrl : 6.0,
        margin: Number.isFinite(margin) && margin >= 0 ? margin : 0.30,
    }
}

/** Dólar de custo → micro-reais cobrados do cliente (já com câmbio e margem). */
export function usdToCustomerMicros(usd: number, rates: CreditRates = creditRates()): number {
    if (!Number.isFinite(usd) || usd <= 0) return 0
    return Math.max(1, Math.round(usd * rates.usdBrl * (1 + rates.margin) * MICROS_PER_REAL))
}

export const reaisToMicros = (reais: number) => Math.round(reais * MICROS_PER_REAL)
export const microsToReais = (micros: number) => micros / MICROS_PER_REAL

/** "R$ 12,34" (valores abaixo de 1 centavo aparecem como "menos de R$ 0,01"). */
export function formatMicros(micros: number): string {
    const reais = microsToReais(micros)
    if (reais > 0 && reais < 0.01) return 'menos de R$ 0,01'
    return reais.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

/**
 * Custo médio de uma conversa completa, em reais, quando o cliente ainda não
 * tem histórico. Medido nas conversas reais da Camila (dez/2026): ~6 mensagens
 * da cliente por conversa, gpt-6-luna. Arredondado para cima de propósito.
 */
export const DEFAULT_COST_PER_CONVERSATION_REAIS = 0.10
/** Com menos conversas que isto, a média do próprio cliente ainda não é confiável. */
export const MIN_CONVERSATIONS_FOR_OWN_AVERAGE = 20

export interface UsageHistory {
    /** Gasto (micro-reais) e conversas atendidas pela IA no período. */
    spentMicros: number
    conversations: number
    /** Dias do período (para achar o ritmo por dia). */
    days: number
}

export interface Estimate {
    costPerConversationReais: number
    /** true = média das conversas do próprio cliente; false = estimativa padrão. */
    fromOwnHistory: boolean
    /** Conversas por dia no ritmo atual (null = sem histórico). */
    conversationsPerDay: number | null
}

export function estimate(history: UsageHistory | null): Estimate {
    const enough = !!history && history.conversations >= MIN_CONVERSATIONS_FOR_OWN_AVERAGE && history.spentMicros > 0
    const own = enough ? microsToReais(history!.spentMicros) / history!.conversations : 0
    const perDay = history && history.days > 0 && history.conversations > 0 ? history.conversations / history.days : null
    return {
        costPerConversationReais: enough ? Math.max(own, 0.01) : DEFAULT_COST_PER_CONVERSATION_REAIS,
        fromOwnHistory: enough,
        conversationsPerDay: perDay,
    }
}

/** Quantas conversas um valor (reais) atende, arredondado para baixo de forma "redonda" (10, 50, 100…). */
export function conversationsFor(reais: number, est: Estimate): number {
    const raw = Math.floor(reais / est.costPerConversationReais)
    if (raw >= 1000) return Math.floor(raw / 100) * 100
    if (raw >= 100) return Math.floor(raw / 10) * 10
    return raw
}

/** Quanto tempo um valor dura num ritmo de conversas por dia ("3 meses", "25 dias"…). */
export function durationLabel(reais: number, est: Estimate, perDay: number): string {
    if (perDay <= 0) return ''
    const days = Math.floor(conversationsFor(reais, est) / perDay)
    if (days >= 730) return 'mais de 2 anos'
    if (days >= 365) return 'mais de 1 ano'
    if (days >= 60) return `uns ${Math.floor(days / 30)} meses`
    if (days >= 30) return 'mais de 1 mês'
    if (days >= 14) return `umas ${Math.floor(days / 7)} semanas`
    if (days >= 2) return `uns ${days} dias`
    return 'menos de 2 dias'
}

/** Pacotes de recarga: o maior pacote que cabe no valor pago (juros do parcelamento não viram crédito). */
export function creditForPayment(paidReais: number, packs: readonly number[]): number {
    const sorted = [...packs].sort((a, b) => b - a)
    const pack = sorted.find(p => paidReais + 0.5 >= p)
    return pack ?? Math.floor(paidReais)
}
