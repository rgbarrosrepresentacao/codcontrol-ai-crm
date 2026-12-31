import { describe, expect, it } from 'vitest'
import { kiwifyKeys } from './kiwify'
import { monthTotals, salesWindow, toSale } from './kiwify-stats'

const raw = (status: string, created_at: string, charge = 5999, net = 5300) => ({
    id: status + created_at, status, created_at, net_amount: net, payment: { charge_amount: charge },
    customer: { name: 'Cliente Teste', email: 'teste@example.com' },
})

describe('Financeiro Kiwify', () => {
    it('só soma vendas pagas do mês, no horário de Brasília', () => {
        const sales = [
            raw('paid', '2026-12-10T12:00:00.000Z'),
            raw('approved', '2027-01-01T01:00:00.000Z'), // ainda 31/12 em Brasília
            raw('paid', '2026-11-30T12:00:00.000Z'),     // mês passado
            raw('waiting_payment', '2026-12-11T12:00:00.000Z'),
            raw('refunded', '2026-12-12T12:00:00.000Z'),
        ].map(toSale)
        expect(monthTotals(sales, new Date('2026-12-31T20:00:00.000Z'))).toEqual({ count: 2, grossCents: 11998, netCents: 10600 })
    })

    it('pede no máximo 90 dias, incluindo hoje', () => {
        const { start, end } = salesWindow(new Date('2026-12-30T15:00:00.000Z'))
        expect(end).toBe('2026-12-31')
        expect((Date.parse(end) - Date.parse(start)) / 86_400_000).toBeLessThanOrEqual(90)
    })

    it('só considera ligada com as três chaves', () => {
        expect(kiwifyKeys({ KIWIFY_CLIENT_ID: 'a', KIWIFY_CLIENT_SECRET: 'b' })).toBeNull()
        expect(kiwifyKeys({ KIWIFY_CLIENT_ID: 'a', KIWIFY_CLIENT_SECRET: 'b', KIWIFY_ACCOUNT_ID: 'c' })).not.toBeNull()
    })
})
