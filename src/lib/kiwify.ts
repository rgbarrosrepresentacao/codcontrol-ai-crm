// API pública da Kiwify (https://docs.kiwify.com.br).
// As chaves são criadas em Kiwify → Apps → API → Criar API Key.
const BASE = 'https://public-api.kiwify.com/v1'

export type KiwifyKeys = { clientId: string; clientSecret: string; accountId: string }

export function kiwifyKeys(env: Record<string, string | undefined> = process.env): KiwifyKeys | null {
    const clientId = env.KIWIFY_CLIENT_ID?.trim()
    const clientSecret = env.KIWIFY_CLIENT_SECRET?.trim()
    const accountId = env.KIWIFY_ACCOUNT_ID?.trim()
    return clientId && clientSecret && accountId ? { clientId, clientSecret, accountId } : null
}

let cache: { clientId: string; token: string; expiresAt: number } | null = null

async function accessToken(keys: KiwifyKeys): Promise<string> {
    if (cache && cache.clientId === keys.clientId && Date.now() < cache.expiresAt) return cache.token
    const res = await fetch(`${BASE}/oauth/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: keys.clientId, client_secret: keys.clientSecret }),
        cache: 'no-store',
        signal: AbortSignal.timeout(20_000),
    })
    if (!res.ok) throw new Error(`A Kiwify não aceitou as chaves (${res.status})`)
    const data = await res.json()
    const seconds = Number(data.expires_in) || 3600
    cache = { clientId: keys.clientId, token: data.access_token, expiresAt: Date.now() + (seconds - 60) * 1000 }
    return cache.token
}

async function call(path: string, init: RequestInit = {}) {
    const keys = kiwifyKeys()
    if (!keys) throw new Error('Chaves da Kiwify não configuradas')
    const res = await fetch(`${BASE}${path}`, {
        ...init,
        headers: { Authorization: `Bearer ${await accessToken(keys)}`, 'x-kiwify-account-id': keys.accountId },
        cache: 'no-store',
        signal: AbortSignal.timeout(20_000),
    })
    if (!res.ok) {
        const body = await res.json().catch(() => null)
        throw new Error(body?.message || `A Kiwify respondeu ${res.status}`)
    }
    return res.json()
}

export const kiwify = {
    /** Datas no formato AAAA-MM-DD; a Kiwify aceita no máximo 90 dias de intervalo. */
    getSales: (start: string, end: string, page: number) =>
        call(`/sales?start_date=${start}&end_date=${end}&page_size=100&page_number=${page}&view_full_sale_details=true`),
    getAccountBalance: () => call('/balance'),
    refundSale: (orderId: string) => call(`/sales/${encodeURIComponent(orderId)}/refund`, { method: 'POST' }),
}
