import { describe, it, expect, vi, beforeEach } from 'vitest'

// Banco falso: grava cada consulta e responde o que o teste mandar.
const holder = vi.hoisted(() => ({ client: null as unknown }))
vi.mock('@/lib/supabase-admin', () => ({ getSupabaseAdmin: () => holder.client }))
vi.mock('@/lib/crypto', () => ({ encrypt: (s: string) => `cifrado:${s}`, decrypt: (s: string) => s.replace('cifrado:', '') }))
const ownerMock = vi.hoisted(() => vi.fn(async () => true))
vi.mock('@/services/whatsapp/notifications', () => ({ NotificationService: { sendSaleNotification: ownerMock } }))
vi.mock('@/services/push/push', () => ({ notifyUser: vi.fn(async () => 1) }))

import {
    decideGate, creditGate, recordAiUsage, setupNewAccountWallet, creditFromPurchase, resolveAiKey, keyForFeature,
    setAiMode, hashKey, forgetKeyOwners, GRACE_CAP_MICROS, provisionProjectKey,
} from './wallet'

type Op = [string, unknown[]]
interface Call { table: string; ops: Op[]; rpc?: { name: string; args: unknown } }
const isEq = (c: Call, col: string, val: unknown) => c.ops.some(([o, a]) => o === 'eq' && a[0] === col && a[1] === val)
const has = (c: Call, op: string) => c.ops.some(([o]) => o === op)
const arg = (c: Call, op: string) => c.ops.find(([o]) => o === op)![1][0]

function fakeDb(respond: (call: Call) => unknown, errorFor?: (call: Call) => unknown): Call[] {
    const calls: Call[] = []
    const make = (call: Call) => {
        const builder: Record<string, unknown> = new Proxy({}, {
            get(_t, prop) {
                if (prop === 'then') return (res: (v: unknown) => unknown) => Promise.resolve({ data: respond(call) ?? null, error: errorFor?.(call) ?? null }).then(res)
                return (...args: unknown[]) => { call.ops.push([String(prop), args]); return builder }
            },
        })
        return builder
    }
    holder.client = {
        from(table: string) { const call: Call = { table, ops: [] }; calls.push(call); return make(call) },
        rpc(name: string, args: unknown) { const call: Call = { table: 'rpc', ops: [], rpc: { name, args } }; calls.push(call); return make(call) },
    }
    return calls
}
const client = () => holder.client as never

const USER = '11111111-1111-4111-8111-111111111111'
const wallet = (over: Record<string, unknown> = {}) => ({
    user_id: USER, mode: 'credits', balance_micros: 0, grace_used_micros: 0, key_hash: null, trial_whatsapp: null,
    low_alert_at: null, empty_alert_at: null, ...over,
})

beforeEach(() => {
    ownerMock.mockClear()
    forgetKeyOwners()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
})

describe('pode responder? (regra pura)', () => {
    it('chave própria ou sem carteira: sempre responde', () => {
        expect(decideGate(null, false)).toEqual({ allowed: true })
        expect(decideGate({ mode: 'own_key', balance_micros: 0, grace_used_micros: 0 }, false)).toEqual({ allowed: true })
    })
    it('com saldo, responde', () => {
        expect(decideGate({ mode: 'credits', balance_micros: 10, grace_used_micros: 0 }, false)).toEqual({ allowed: true })
    })
    it('sem saldo: termina a conversa em andamento, não começa conversa nova', () => {
        expect(decideGate({ mode: 'credits', balance_micros: 0, grace_used_micros: 0 }, true)).toEqual({ allowed: true, grace: true })
        expect(decideGate({ mode: 'credits', balance_micros: 0, grace_used_micros: 0 }, false)).toEqual({ allowed: false, reason: 'sem_credito' })
    })
    it('a folga tem limite (o dono não absorve gasto sem fim)', () => {
        expect(decideGate({ mode: 'credits', balance_micros: 0, grace_used_micros: GRACE_CAP_MICROS }, true)).toEqual({ allowed: false, reason: 'sem_credito' })
    })
})

describe('creditGate (com o banco)', () => {
    it('sem saldo e cliente nova: bloqueia e avisa o dono uma vez', async () => {
        const calls = fakeDb(c => {
            if (c.table === 'ai_wallets' && has(c, 'select') && !has(c, 'update')) return wallet()
            if (c.table === 'messages') return null // nenhuma resposta nas últimas 3 h
            if (c.table === 'ai_wallets' && has(c, 'update')) return { user_id: USER } // marcou o aviso agora
            if (c.table === 'profiles') return { notification_whatsapp: '5598900000000' }
            if (c.table === 'whatsapp_instances') return [{ id: 'i1', user_id: USER, instance_name: 'suporte', provider_type: 'EVOLUTION', status: 'connected' }]
            return null
        })
        const r = await creditGate(client(), USER, 'contato-1')
        expect(r).toEqual({ allowed: false, reason: 'sem_credito' })
        const msgQuery = calls.find(c => c.table === 'messages')!
        expect(isEq(msgQuery, 'from_me', true)).toBe(true)
        expect(ownerMock).toHaveBeenCalledTimes(1)
        expect(String((ownerMock.mock.calls[0] as unknown[])[1])).toContain('créditos de IA acabaram')
    })
    it('sem saldo mas conversa em andamento: responde', async () => {
        fakeDb(c => {
            if (c.table === 'ai_wallets') return wallet()
            if (c.table === 'messages') return { id: 'm1' }
            return null
        })
        expect(await creditGate(client(), USER, 'contato-1')).toEqual({ allowed: true, grace: true })
        expect(ownerMock).not.toHaveBeenCalled()
    })
    it('erro no banco nunca derruba o atendimento', async () => {
        holder.client = { from() { throw new Error('caiu') } }
        expect(await creditGate(client(), USER, 'contato-1')).toEqual({ allowed: true })
    })
})

describe('medidor: cada uso da IA', () => {
    it('crédito: registra o uso e desconta do saldo (com câmbio e margem)', async () => {
        const calls = fakeDb(c => {
            if (c.table === 'ai_wallets' && has(c, 'select')) return { user_id: USER, mode: 'credits' }
            if (c.table === 'rpc') return [{ balance_micros: 20_000_000, grace_used_micros: 0 }]
            return null
        })
        await recordAiUsage('sk-projeto-do-cliente-123456789012345', { kind: 'chat', model: 'gpt-6-luna', inputTokens: 10_000, outputTokens: 300, costUsd: 0.00115 })
        const lookup = calls.find(c => c.table === 'ai_wallets')!
        expect(isEq(lookup, 'key_hash', hashKey('sk-projeto-do-cliente-123456789012345'))).toBe(true)
        const usage = calls.find(c => c.table === 'ai_usage')!
        expect(arg(usage, 'insert')).toMatchObject({ user_id: USER, kind: 'chat', mode: 'credits', charged_micros: Math.round(0.00115 * 6 * 1.3 * 1e6) })
        const rpc = calls.find(c => c.table === 'rpc')!
        expect(rpc.rpc).toEqual({ name: 'ai_wallet_debit', args: { p_user: USER, p_micros: Math.round(0.00115 * 6 * 1.3 * 1e6) } })
    })
    it('chave própria: registra o uso (para a estimativa) mas não cobra', async () => {
        const calls = fakeDb(c => (c.table === 'ai_wallets' ? { user_id: USER, mode: 'own_key' } : null))
        await recordAiUsage('sk-chave-propria-1234567890123456789', { kind: 'chat', model: 'gpt-6-luna', costUsd: 0.001 })
        expect(arg(calls.find(c => c.table === 'ai_usage')!, 'insert')).toMatchObject({ charged_micros: 0, mode: 'own_key' })
        expect(calls.some(c => c.table === 'rpc')).toBe(false)
    })
    it('chave de ninguém (ou sem custo): não grava nada', async () => {
        const calls = fakeDb(() => null)
        await recordAiUsage('sk-desconhecida-12345678901234567890', { kind: 'chat', model: 'x', costUsd: 0.001 })
        await recordAiUsage('sk-qualquer-12345678901234567890123', { kind: 'chat', model: 'x', costUsd: 0 })
        expect(calls.some(c => c.table === 'ai_usage')).toBe(false)
    })
    it('carteira criada logo depois: em 1 minuto o gasto volta a ser anotado', async () => {
        vi.useFakeTimers()
        try {
            let walletExists = false
            const calls = fakeDb(c => (c.table === 'ai_wallets' && walletExists ? { user_id: USER, mode: 'own_key' } : null))
            const key = 'sk-chave-nova-1234567890123456789012'
            await recordAiUsage(key, { kind: 'chat', model: 'gpt-6-luna', costUsd: 0.001 })
            expect(calls.some(c => c.table === 'ai_usage')).toBe(false)
            walletExists = true
            vi.advanceTimersByTime(30_000)
            await recordAiUsage(key, { kind: 'chat', model: 'gpt-6-luna', costUsd: 0.001 })
            expect(calls.some(c => c.table === 'ai_usage')).toBe(false) // ainda dentro do minuto
            vi.advanceTimersByTime(31_000)
            await recordAiUsage(key, { kind: 'chat', model: 'gpt-6-luna', costUsd: 0.001 })
            expect(calls.filter(c => c.table === 'ai_usage')).toHaveLength(1)
        } finally {
            vi.useRealTimers()
        }
    })
    it('saldo ficou baixo: avisa o dono (uma vez)', async () => {
        fakeDb(c => {
            if (c.table === 'ai_wallets' && has(c, 'update')) return { user_id: USER }
            if (c.table === 'ai_wallets') return { user_id: USER, mode: 'credits' }
            if (c.table === 'rpc') return [{ balance_micros: 3_000_000, grace_used_micros: 0 }]
            if (c.table === 'profiles') return { notification_whatsapp: '5598900000000' }
            if (c.table === 'whatsapp_instances') return [{ id: 'i1', user_id: USER, instance_name: 'suporte', provider_type: 'EVOLUTION', status: 'connected' }]
            return null
        })
        await recordAiUsage('sk-projeto-do-cliente-123456789012345', { kind: 'chat', model: 'gpt-6-luna', costUsd: 0.001 })
        expect(ownerMock).toHaveBeenCalledTimes(1)
        expect(String((ownerMock.mock.calls[0] as unknown[])[1])).toContain('estão acabando')
    })
})

describe('conta nova: presente do teste grátis', () => {
    it('com créditos ativos no sistema: carteira em créditos + R$ 5 uma vez por número', async () => {
        vi.stubEnv('OPENAI_ADMIN_KEY', 'sk-admin-x')
        const calls = fakeDb(() => null)
        await setupNewAccountWallet(client(), USER, '5598911112222')
        const up = calls.find(c => c.table === 'ai_wallets' && has(c, 'upsert'))!
        expect(arg(up, 'upsert')).toEqual({ user_id: USER, mode: 'credits' })
        const rpc = calls.find(c => c.table === 'rpc')!
        expect(rpc.rpc).toMatchObject({ name: 'ai_wallet_credit', args: { p_user: USER, p_micros: 5_000_000, p_kind: 'bonus_teste', p_external_id: 'bonus:5598911112222' } })
    })
    it('número que já ganhou o presente: não ganha de novo', async () => {
        vi.stubEnv('OPENAI_ADMIN_KEY', 'sk-admin-x')
        const calls = fakeDb(() => null, c => (c.table === 'ai_wallets' && has(c, 'update') ? { code: '23505' } : null))
        await setupNewAccountWallet(client(), USER, '5598911112222')
        expect(calls.some(c => c.table === 'rpc')).toBe(false)
    })
    it('sem créditos ativos no sistema: conta usa chave própria, sem presente', async () => {
        vi.stubEnv('OPENAI_ADMIN_KEY', '')
        const calls = fakeDb(() => null)
        await setupNewAccountWallet(client(), USER, '5598911112222')
        expect(arg(calls.find(c => c.table === 'ai_wallets')!, 'upsert')).toEqual({ user_id: USER, mode: 'own_key' })
        expect(calls.some(c => c.table === 'rpc')).toBe(false)
    })
})

describe('recarga pela Kiwify', () => {
    it('lança o valor do pacote, sem duplicar (id do pedido) e passa a usar os créditos', async () => {
        const calls = fakeDb(c => {
            if (c.table === 'profiles') return { id: USER }
            if (c.table === 'rpc') return 35_000_000
            return null
        })
        const r = await creditFromPurchase(client(), { email: 'ana@exemplo.com', paidReais: 31.9, orderId: 'pedido-9', refund: false, productName: 'Créditos de IA R$ 30' })
        expect(r).toEqual({ ok: true, creditedReais: 30, balanceMicros: 35_000_000 })
        expect(calls.find(c => c.table === 'rpc')!.rpc).toMatchObject({ args: { p_micros: 30_000_000, p_kind: 'recarga', p_external_id: 'pedido-9' } })
        expect(arg(calls.find(c => c.table === 'ai_wallets' && has(c, 'update'))!, 'update')).toEqual({ mode: 'credits' })
    })
    it('estorno tira o valor do saldo', async () => {
        const calls = fakeDb(c => (c.table === 'profiles' ? { id: USER } : c.table === 'rpc' ? 0 : null))
        const r = await creditFromPurchase(client(), { email: 'ana@exemplo.com', paidReais: 50, orderId: 'pedido-9', refund: true })
        expect(r).toMatchObject({ ok: true, creditedReais: -50 })
        expect(calls.find(c => c.table === 'rpc')!.rpc).toMatchObject({ args: { p_micros: -50_000_000, p_kind: 'estorno', p_external_id: 'pedido-9:estorno' } })
    })
    it('e-mail sem conta: não lança (o dono é avisado pela Kiwify)', async () => {
        fakeDb(() => null)
        expect(await creditFromPurchase(client(), { email: 'x@y.com', paidReais: 30, orderId: 'p', refund: false })).toEqual({ ok: false, reason: 'sem_conta' })
    })
})

describe('qual chave a IA usa', () => {
    it('chave própria: usa a do cliente e anota o hash para o medidor', async () => {
        const calls = fakeDb(c => (c.table === 'ai_wallets' && has(c, 'select') ? null : null))
        const r = await resolveAiKey(client(), { id: USER, openai_api_key: 'sk-minha-chave-123456789012345678901' })
        expect(r).toEqual({ key: 'sk-minha-chave-123456789012345678901', mode: 'own_key' })
        expect(arg(calls.find(c => has(c, 'upsert'))!, 'upsert')).toMatchObject({ mode: 'own_key', key_hash: hashKey('sk-minha-chave-123456789012345678901') })
    })
    it('créditos: cria o projeto na OpenAI uma vez e usa a chave do projeto', async () => {
        vi.stubEnv('OPENAI_ADMIN_KEY', 'sk-admin-x')
        const fetchMock = vi.fn()
            .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'proj_1' }), { status: 200 }))
            .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'svc_1', api_key: { value: 'sk-svcacct-novo-1234567890123456' } }), { status: 200 }))
        vi.stubGlobal('fetch', fetchMock)
        const calls = fakeDb(c => (c.table === 'ai_wallets' && has(c, 'select') ? wallet() : null))
        const r = await resolveAiKey(client(), { id: USER, email: 'ana@exemplo.com', openai_api_key: null })
        expect(r).toEqual({ key: 'sk-svcacct-novo-1234567890123456', mode: 'credits' })
        expect(fetchMock.mock.calls[0][0]).toBe('https://api.openai.com/v1/organization/projects')
        expect(fetchMock.mock.calls[1][0]).toBe('https://api.openai.com/v1/organization/projects/proj_1/service_accounts')
        expect(arg(calls.find(c => c.table === 'ai_wallet_keys' && has(c, 'upsert'))!, 'upsert')).toMatchObject({ user_id: USER, openai_project_id: 'proj_1', key_encrypted: 'cifrado:sk-svcacct-novo-1234567890123456' })
    })
    it('créditos já criados: reaproveita a chave guardada (sem chamar a OpenAI)', async () => {
        vi.stubEnv('OPENAI_ADMIN_KEY', 'sk-admin-x')
        const fetchMock = vi.fn()
        vi.stubGlobal('fetch', fetchMock)
        fakeDb(c => (c.table === 'ai_wallet_keys' ? { key_encrypted: 'cifrado:sk-guardada-12345678901234567890', archived_at: null } : null))
        expect(await provisionProjectKey(client(), USER, 'ana')).toBe('sk-guardada-12345678901234567890')
        expect(fetchMock).not.toHaveBeenCalled()
    })
    it('recurso do painel sem saldo: não libera e explica', async () => {
        vi.stubEnv('OPENAI_ADMIN_KEY', 'sk-admin-x')
        fakeDb(c => {
            if (c.table === 'ai_wallets') return wallet({ balance_micros: 0 })
            if (c.table === 'ai_wallet_keys') return { key_encrypted: 'cifrado:sk-guardada-12345678901234567890', archived_at: null }
            return null
        })
        const r = await keyForFeature(client(), { id: USER, openai_api_key: null })
        expect(r.key).toBeNull()
        expect(r.error).toContain('créditos de IA acabaram')
    })
})

describe('trocar o jeito de pagar a IA', () => {
    it('créditos sem estar ativo no sistema: explica', async () => {
        vi.stubEnv('OPENAI_ADMIN_KEY', '')
        fakeDb(() => null)
        expect(await setAiMode(client(), USER, 'credits')).toEqual({ ok: false, error: 'Os créditos de IA ainda não foram ativados no sistema.' })
    })
    it('chave própria: confere o formato antes de salvar', async () => {
        fakeDb(() => null)
        expect((await setAiMode(client(), USER, 'own_key', 'abc')).ok).toBe(false)
        const calls = fakeDb(() => null)
        expect(await setAiMode(client(), USER, 'own_key', 'sk-proj-1234567890abcdefghij')).toEqual({ ok: true })
        expect(arg(calls.find(c => c.table === 'profiles')!, 'update')).toEqual({ openai_api_key: 'sk-proj-1234567890abcdefghij' })
    })
})
