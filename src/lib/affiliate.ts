/**
 * Afiliado da Kiwify: o código (afid) que vem no link de divulgação. Fica guardado no
 * navegador, sem prazo (como o cookie "eterno" configurado na Kiwify), até a pessoa criar
 * a conta; depois fica na própria conta (profiles.affiliate_id) e vai no link de pagamento.
 */
const KEY = 'affiliate_id'

export function cleanAffiliateId(value: unknown): string | null {
    const id = typeof value === 'string' ? value.trim() : ''
    return /^[A-Za-z0-9_-]{4,40}$/.test(id) ? id : null
}

/** Código que veio no endereço (?afid= da Kiwify ou ?ref=). */
export function affiliateFromQuery(query: string): string | null {
    const params = new URLSearchParams(query)
    return cleanAffiliateId(params.get('afid')) || cleanAffiliateId(params.get('ref'))
}

/** O que o afiliado colou: o link da Kiwify, o link do CodControl ou só o código. */
export function affiliateFromInput(input: string): string | null {
    const text = input.trim()
    const start = text.indexOf('?')
    if (start >= 0) return affiliateFromQuery(text.slice(start + 1).split('#')[0])
    return /[./]/.test(text) ? null : cleanAffiliateId(text)
}

export const affiliateLink = (id: string, origin: string) => `${origin}/?afid=${encodeURIComponent(id)}`

type Store = Pick<Storage, 'getItem' | 'setItem'>

/** Vale o último clique: um link de outro afiliado troca o anterior. */
export function rememberAffiliate(query: string, store: Store): void {
    const id = affiliateFromQuery(query)
    if (id) store.setItem(KEY, id)
}

export const storedAffiliate = (store: Store): string | null => cleanAffiliateId(store.getItem(KEY))
