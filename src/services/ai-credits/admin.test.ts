import { describe, it, expect, vi } from 'vitest'

const holder = vi.hoisted(() => ({ client: null as unknown }))
vi.mock('@/lib/supabase-admin', () => ({ getSupabaseAdmin: () => holder.client }))
vi.mock('@/services/whatsapp/notifications', () => ({ NotificationService: { sendSaleNotification: vi.fn() } }))
vi.mock('@/services/push/push', () => ({ notifyUser: vi.fn(async () => 1) }))

import { buildAdminCredits, statusOf, grantManualCredit, conversationsByCustomer, adminCreditsOverview } from './admin'

const NOW = new Date('2026-12-20T12:00:00Z')
const RATES = { usdBrl: 6, margin: 0.3 }
const R = (reais: number) => Math.round(reais * 1_000_000)

const profiles = [
    { id: 'admin', name: 'Dono', email: 'dono@x.com', is_admin: true },
    { id: 'ana', name: 'Ana', email: 'ana@x.com' },
    { id: 'bia', name: 'Bia', email: 'bia@x.com' },
    { id: 'caio', name: 'Caio', email: 'caio@x.com' },
    { id: 'dani', name: 'Dani', email: 'dani@x.com' },
]
const wallets = [
    { user_id: 'admin', mode: 'own_key' as const, balance_micros: 0, trial_whatsapp: null },
    { user_id: 'ana', mode: 'credits' as const, balance_micros: R(22), trial_whatsapp: '5511' },
    { user_id: 'bia', mode: 'credits' as const, balance_micros: R(3), trial_whatsapp: '5522' },
    { user_id: 'caio', mode: 'credits' as const, balance_micros: 0, trial_whatsapp: '5533' },
    { user_id: 'dani', mode: 'own_key' as const, balance_micros: 0, trial_whatsapp: null },
]
const transactions = [
    { user_id: 'ana', kind: 'bonus_teste', amount_micros: R(5), created_at: '2026-12-10T10:00:00Z' },
    { user_id: 'ana', kind: 'recarga', amount_micros: R(30), created_at: '2026-12-15T10:00:00Z' },
    { user_id: 'ana', kind: 'recarga', amount_micros: R(50), created_at: '2026-10-01T10:00:00Z' }, // fora dos 30 dias
    { user_id: 'bia', kind: 'bonus_teste', amount_micros: R(5), created_at: '2026-12-12T10:00:00Z' },
    { user_id: 'caio', kind: 'bonus_teste', amount_micros: R(5), created_at: '2026-12-01T10:00:00Z' },
    { user_id: 'caio', kind: 'recarga', amount_micros: R(30), created_at: '2026-12-02T10:00:00Z' },
    { user_id: 'caio', kind: 'estorno', amount_micros: R(-30), created_at: '2026-12-03T10:00:00Z' },
    { user_id: 'admin', kind: 'recarga', amount_micros: R(100), created_at: '2026-12-15T10:00:00Z' }, // o dono testando: não é receita
]
const usage30 = [
    { user_id: 'ana', cost_usd: 0.5, charged_micros: R(3.9), mode: 'credits' },
    { user_id: 'bia', cost_usd: 0.25, charged_micros: R(1.95), mode: 'credits' },
    { user_id: 'dani', cost_usd: 1, charged_micros: 0, mode: 'own_key' },
    { user_id: 'admin', cost_usd: 2, charged_micros: R(15.6), mode: 'credits' },
]

describe('situação de cada cliente', () => {
    it('chave própria, zerado, acabando (abaixo de R$ 5) e ok', () => {
        expect(statusOf('own_key', 0)).toBe('chave_propria')
        expect(statusOf('credits', 0)).toBe('zerado')
        expect(statusOf('credits', R(4.99))).toBe('acabando')
        expect(statusOf('credits', R(5))).toBe('ok')
    })
})

describe('painel do administrador', () => {
    const { rows, summary } = buildAdminCredits({
        wallets, profiles, usage30, transactions,
        conversations30: new Map([['ana', 40], ['bia', 12]]), now: NOW, rates: RATES,
    })

    it('não mostra a conta do próprio administrador', () => {
        expect(rows.map(r => r.userId)).not.toContain('admin')
        expect(rows).toHaveLength(4)
    })
    it('quem precisa de atenção vem primeiro: zerado, acabando, depois quem gasta mais', () => {
        expect(rows.map(r => r.userId)).toEqual(['caio', 'bia', 'ana', 'dani'])
    })
    it('linha do cliente: saldo, gasto, conversas e última recarga', () => {
        const ana = rows.find(r => r.userId === 'ana')!
        expect(ana).toMatchObject({ status: 'ok', balanceMicros: R(22), spent30Micros: R(3.9), conversations30: 40, lastRechargeAt: '2026-12-15T10:00:00Z', onlyTrial: false })
    })
    it('"só usou o teste": ganhou o presente e nunca ficou com recarga (estorno anula)', () => {
        expect(rows.find(r => r.userId === 'bia')!.onlyTrial).toBe(true)
        expect(rows.find(r => r.userId === 'caio')!.onlyTrial).toBe(true)
        expect(rows.find(r => r.userId === 'dani')!.onlyTrial).toBe(false)
    })
    it('chave própria mostra quanto custaria em créditos', () => {
        expect(rows.find(r => r.userId === 'dani')!.spent30Micros).toBe(Math.round(1 * 6 * 1.3 * 1e6))
    })
    it('resumo do dono: recargas, custo real na OpenAI e resultado', () => {
        expect(summary.recharges30Micros).toBe(R(30) + R(30) - R(30)) // Ana 30 + Caio 30 − estorno 30
        expect(summary.openaiCost30Micros).toBe(Math.round((0.5 + 0.25) * 6 * 1e6)) // só quem usa créditos, sem margem
        expect(summary.result30Micros).toBe(summary.recharges30Micros - summary.openaiCost30Micros)
        expect(summary.balancesHeldMicros).toBe(R(22) + R(3))
        expect(summary.trialGifts30Micros).toBe(R(15))
        expect(summary).toMatchObject({ customersCredits: 3, customersOwnKey: 1, lowCount: 1, emptyCount: 1, onlyTrialCount: 2 })
    })
})

describe('conta do dono', () => {
    it('não entra nas contas do negócio (nem recarga de teste, nem gasto)', () => {
        const { summary } = buildAdminCredits({ wallets, profiles, usage30, transactions, conversations30: new Map(), now: NOW, rates: RATES })
        expect(summary.recharges30Micros).toBe(R(30))
        expect(summary.openaiCost30Micros).toBe(Math.round(0.75 * 6 * 1e6))
    })
})

// Banco falso por tabela: anota cada consulta e devolve as linhas da tabela.
function fakeTables(data: Record<string, unknown[]>) {
    const calls: Array<{ table: string; ops: Array<[string, unknown[]]> }> = []
    const client = {
        from(table: string) {
            const call = { table, ops: [] as Array<[string, unknown[]]> }
            calls.push(call)
            const b: Record<string, unknown> = new Proxy({}, {
                get(_t, prop) {
                    if (prop === 'then') return (res: (v: unknown) => unknown) => Promise.resolve({ data: data[table] ?? [], error: null }).then(res)
                    return (...args: unknown[]) => { call.ops.push([String(prop), args]); return b }
                },
            })
            return b
        },
    }
    return { client, calls }
}

describe('conversas por cliente', () => {
    it('conta cada contato uma vez, só nos números de quem é cliente', async () => {
        const { client, calls } = fakeTables({
            whatsapp_instances: [{ id: 'i-ana', user_id: 'ana' }, { id: 'i-bia', user_id: 'bia' }],
            messages: [
                { instance_id: 'i-ana', contact_id: 'c1' }, { instance_id: 'i-ana', contact_id: 'c1' },
                { instance_id: 'i-ana', contact_id: 'c2' }, { instance_id: 'i-bia', contact_id: 'c3' },
                { instance_id: 'i-ana', contact_id: null }, { instance_id: 'i-outro', contact_id: 'c9' },
            ],
        })
        const map = await conversationsByCustomer(client as never, ['ana', 'bia'], '2026-11-20T00:00:00Z')
        expect(Object.fromEntries(map)).toEqual({ ana: 2, bia: 1 })
        const msgQuery = calls.find(c => c.table === 'messages')!
        expect(msgQuery.ops).toContainEqual(['eq', ['from_me', true]])
        expect(msgQuery.ops).toContainEqual(['in', ['instance_id', ['i-ana', 'i-bia']]])
        expect(msgQuery.ops).toContainEqual(['range', [0, 999]])
    })
    it('sem clientes: nem consulta o banco', async () => {
        const { client, calls } = fakeTables({})
        expect((await conversationsByCustomer(client as never, [], '2026-11-20T00:00:00Z')).size).toBe(0)
        expect(calls).toHaveLength(0)
    })
})

describe('visão completa (com o banco)', () => {
    it('nem busca o uso da conta do dono, e busca em partes ordenadas', async () => {
        const { client, calls } = fakeTables({
            profiles, ai_wallets: wallets, ai_credit_transactions: transactions,
            ai_usage: usage30.filter(u => u.user_id !== 'admin'),
            whatsapp_instances: [{ id: 'i-ana', user_id: 'ana' }],
            messages: [{ instance_id: 'i-ana', contact_id: 'c1' }],
        })
        const { rows } = await adminCreditsOverview(client as never, NOW)
        const usageQuery = calls.find(c => c.table === 'ai_usage')!
        expect(usageQuery.ops).toContainEqual(['not', ['user_id', 'in', '(admin)']])
        expect(usageQuery.ops).toContainEqual(['order', ['id']])
        expect(usageQuery.ops).toContainEqual(['range', [0, 999]])
        expect(calls.find(c => c.table === 'whatsapp_instances')!.ops).toContainEqual(['in', ['user_id', ['ana', 'bia', 'caio', 'dani']]])
        expect(rows.find(r => r.userId === 'ana')!.conversations30).toBe(1)
        expect(rows.map(r => r.userId)).not.toContain('admin')
    })
})

describe('dar crédito na mão', () => {
    function fake(profileFound: boolean, rpcResult: unknown = R(15)) {
        const calls: Array<{ name?: string; args?: unknown }> = []
        holder.client = {
            from() {
                const b: Record<string, unknown> = new Proxy({}, { get(_t, p) { return p === 'maybeSingle' ? async () => ({ data: profileFound ? { id: 'ana' } : null }) : () => b } })
                return b
            },
            rpc(name: string, args: unknown) { calls.push({ name, args }); return Promise.resolve({ data: rpcResult, error: null }) },
        }
        return calls
    }
    it('lança como ajuste do administrador, sem id externo (pode dar mais de uma vez)', async () => {
        const calls = fake(true)
        const r = await grantManualCredit(holder.client as never, { userId: 'ana', reais: 10, note: 'compensação' })
        expect(r).toEqual({ ok: true, balanceMicros: R(15) })
        expect(calls[0]).toEqual({ name: 'ai_wallet_credit', args: { p_user: 'ana', p_micros: R(10), p_kind: 'ajuste', p_source: 'admin', p_external_id: null, p_note: 'compensação' } })
    })
    it('valor zero ou absurdo não passa', async () => {
        fake(true)
        expect((await grantManualCredit(holder.client as never, { userId: 'ana', reais: 0, note: '' })).ok).toBe(false)
        expect((await grantManualCredit(holder.client as never, { userId: 'ana', reais: 5000, note: '' })).ok).toBe(false)
    })
    it('cliente que não existe: explica', async () => {
        fake(false)
        expect(await grantManualCredit(holder.client as never, { userId: 'x', reais: 10, note: '' })).toEqual({ ok: false, error: 'Cliente não encontrado.' })
    })
})
