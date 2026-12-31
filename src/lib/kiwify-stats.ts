// Contas do Financeiro Kiwify (valores em centavos, como a Kiwify envia).
export type Sale = {
    id: string
    status: string
    paid: boolean
    name: string
    email: string
    grossCents: number
    netCents: number
    createdAt: string
}

// Só os campos que usamos da venda devolvida pela API.
type RawSale = {
    id?: string
    status?: string
    created_at?: string
    net_amount?: number
    payment?: { charge_amount?: number; net_amount?: number }
    customer?: { name?: string; email?: string }
}

const PAID = new Set(['paid', 'approved'])
const DAY = 86_400_000

export function toSale(raw: RawSale): Sale {
    const net = Number(raw?.net_amount ?? raw?.payment?.net_amount ?? 0) || 0
    return {
        id: String(raw?.id ?? ''),
        status: String(raw?.status ?? ''),
        paid: PAID.has(raw?.status ?? ''),
        name: raw?.customer?.name || 'Desconhecido',
        email: raw?.customer?.email || '',
        grossCents: Number(raw?.payment?.charge_amount ?? net) || 0,
        netCents: net,
        createdAt: String(raw?.created_at ?? ''),
    }
}

/** Últimos 90 dias, o máximo que a Kiwify entrega de uma vez (inclui hoje). */
export function salesWindow(now = new Date()) {
    const day = (ms: number) => new Date(ms).toISOString().slice(0, 10)
    return { start: day(now.getTime() - 88 * DAY), end: day(now.getTime() + DAY) }
}

const monthKey = (date: Date) =>
    new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit' }).format(date)

/** Vendas pagas do mês atual, no horário de Brasília. */
export function monthTotals(sales: Sale[], now = new Date()) {
    const month = monthKey(now)
    const paid = sales.filter(s => s.paid && !Number.isNaN(Date.parse(s.createdAt)) && monthKey(new Date(s.createdAt)) === month)
    return {
        count: paid.length,
        grossCents: paid.reduce((sum, s) => sum + s.grossCents, 0),
        netCents: paid.reduce((sum, s) => sum + s.netCents, 0),
    }
}
