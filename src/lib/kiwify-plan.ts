/**
 * Descobre qual plano do CodControl a pessoa comprou na Kiwify.
 * Ordem: 1) produto cadastrado no plano; 2) link de pagamento usado;
 * 3) nome do plano/oferta; 4) valor cobrado.
 */

export interface PlanRow {
    slug: string
    kiwify_product_id?: string | null
    kiwify_checkout_url?: string | null
}

/** Links antigos da página inicial (ofertas de R$ 59 e R$ 120). */
export const EXTRA_CHECKOUTS: Record<string, string> = {
    i7DjjOL: 'basico',
    unGMIpe: 'pro',
}

/** "https://pay.kiwify.com.br/AbC123?x=1" ou "AbC123" → "AbC123" */
export function checkoutCode(link: string | null | undefined): string {
    const raw = (link || '').trim()
    if (!raw) return ''
    const noQuery = raw.split(/[?#]/)[0].replace(/\/+$/, '')
    const parts = noQuery.split('/')
    return parts[parts.length - 1] || ''
}

/** Valor em reais. A Kiwify manda em centavos (9700 = R$ 97,00). */
export function amountInReais(amount: unknown): number {
    const n = typeof amount === 'string' ? Number(amount) : typeof amount === 'number' ? amount : 0
    if (!Number.isFinite(n) || n <= 0) return 0
    return Number.isInteger(n) && n >= 1000 ? n / 100 : n
}

export function detectPlanSlug(input: {
    productId?: string | null
    checkoutLink?: string | null
    planName?: string | null
    amount?: unknown
    plans: PlanRow[]
}): { slug: string; via: 'produto' | 'link' | 'nome' | 'valor' } {
    const { plans } = input
    const productId = (input.productId || '').trim()
    if (productId) {
        const byProduct = plans.find(p => p.kiwify_product_id && p.kiwify_product_id === productId)
        if (byProduct) return { slug: byProduct.slug, via: 'produto' }
    }

    const code = checkoutCode(input.checkoutLink)
    if (code) {
        const byLink = plans.find(p => checkoutCode(p.kiwify_checkout_url) === code)
        if (byLink) return { slug: byLink.slug, via: 'link' }
        if (EXTRA_CHECKOUTS[code]) return { slug: EXTRA_CHECKOUTS[code], via: 'link' }
    }

    const name = (input.planName || '').toLowerCase()
    if (/ag[eê]ncia|agency|elite/.test(name)) return { slug: 'agencia', via: 'nome' }
    if (/\bpro\b|professional/.test(name)) return { slug: 'pro', via: 'nome' }
    if (/b[aá]sico|basic/.test(name)) return { slug: 'basico', via: 'nome' }

    const reais = amountInReais(input.amount)
    if (reais >= 800) return { slug: 'agencia', via: 'valor' }
    if (reais >= 110) return { slug: 'pro', via: 'valor' }
    return { slug: 'basico', via: 'valor' }
}
