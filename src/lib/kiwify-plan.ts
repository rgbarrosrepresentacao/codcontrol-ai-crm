import { PLAN_SLUG } from '@/lib/offers'

/**
 * O que a pessoa comprou na Kiwify.
 * - "assinatura": o plano único de R$ 59,99/mês → libera a conta no plano Completo.
 * - "codigo": o sistema completo (código do CodControl, pagamento único) →
 *   não cria conta de assinante; só avisa o dono para combinar a instalação.
 */

export type KiwifyPurchase =
    | { kind: 'assinatura'; slug: string }
    | { kind: 'codigo' }
    | { kind: 'creditos' }

/** Valor em reais. A Kiwify manda em centavos (5999 = R$ 59,99). */
export function amountInReais(amount: unknown): number {
    const n = typeof amount === 'string' ? Number(amount) : typeof amount === 'number' ? amount : 0
    if (!Number.isFinite(n) || n <= 0) return 0
    return Number.isInteger(n) && n >= 1000 ? n / 100 : n
}

const SOURCE_CODE_NAME = /c[oó]digo|fonte|source|sistema completo|licen[cç]a/i
/** Pacote de créditos de IA (pagamento único com "Crédito" no nome do produto). */
const CREDITS_NAME = /cr[eé]dito/i

export function classifyKiwifyPurchase(input: {
    /** Tem assinatura (Subscription com id ou subscription_id)? */
    hasSubscription: boolean
    productName?: string | null
    amount?: unknown
}): KiwifyPurchase {
    if (input.hasSubscription) return { kind: 'assinatura', slug: PLAN_SLUG }
    if (CREDITS_NAME.test(input.productName || '')) return { kind: 'creditos' }
    if (SOURCE_CODE_NAME.test(input.productName || '')) return { kind: 'codigo' }
    if (amountInReais(input.amount) >= 1000) return { kind: 'codigo' }
    return { kind: 'assinatura', slug: PLAN_SLUG }
}

/** O aviso traz assinatura de verdade? */
export function hasSubscription(body: Record<string, any>): boolean {
    const sub = body?.Subscription || body?.subscription
    return !!(body?.subscription_id || (sub && typeof sub === 'object' && (sub.id || sub.plan)))
}
