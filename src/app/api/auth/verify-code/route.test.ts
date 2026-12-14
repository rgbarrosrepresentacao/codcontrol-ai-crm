import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { NextRequest } from 'next/server'
import { FakeQuery, fakeStore, type FakeStore } from '@/test-utils/fake-supabase'

let store: FakeStore
const createUser = vi.fn()
const sendText = vi.fn()
const wallet = vi.fn()

vi.mock('@/lib/evolution', () => ({ evolutionApi: { sendTextMessage: (...a: unknown[]) => sendText(...a) } }))
vi.mock('@/services/ai-credits/wallet', () => ({ setupNewAccountWallet: (...a: unknown[]) => wallet(...a) }))
vi.mock('@/lib/supabase-admin', () => ({
    getSupabaseAdmin: () => ({
        from: (table: string) => new FakeQuery(store, table),
        auth: { admin: { createUser: (...a: unknown[]) => createUser(...a) } },
    }),
}))

import { POST } from './route'
import { PLAN_SLUG } from '@/lib/offers'

const req = (body: unknown) => ({ json: async () => body }) as unknown as NextRequest

const BODY = { whatsapp: '98 99999-1234', code: '123456', email: 'Teste@Exemplo.com', name: 'Teste', password: 'segredo123' }

function freshStore(): FakeStore {
    return fakeStore({
        activation_codes: [{
            id: 'cod-1', whatsapp: '5598999991234', code: '123456', used: false,
            expires_at: new Date(Date.now() + 5 * 60_000).toISOString(), created_at: new Date().toISOString(),
        }],
        plans: [{ id: 'plano-1', slug: PLAN_SLUG }],
        profiles: [{ id: 'admin', is_admin: true }],
        whatsapp_instances: [
            { user_id: 'admin', instance_name: 'suporte', provider_type: 'EVOLUTION', status: 'connected', created_at: '2026-12-04' },
        ],
    })
}

beforeEach(() => {
    store = freshStore()
    createUser.mockReset().mockResolvedValue({ data: { user: { id: 'novo-1' } }, error: null })
    sendText.mockReset().mockResolvedValue({ key: { id: 'boas-vindas' } })
    wallet.mockReset().mockResolvedValue(undefined)
    vi.spyOn(console, 'log').mockImplementation(() => undefined)
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    delete process.env.AUTH_INSTANCE_NAME
    delete process.env.AUTH_INSTANCE_API_KEY
})

describe('confirmação do código de cadastro', () => {
    it('cria a conta com o teste de 7 dias, sem precisar da configuração antiga do servidor', async () => {
        const res = await POST(req(BODY))
        expect(res.status).toBe(200)
        expect(await res.json()).toMatchObject({ success: true })

        expect(store.updates).toContainEqual({ table: 'activation_codes', patch: { used: true } })
        expect(createUser).toHaveBeenCalledWith(expect.objectContaining({ email: 'teste@exemplo.com', password: 'segredo123', email_confirm: true }))
        const profile = store.upserts.find(u => u.table === 'profiles')?.row
        expect(profile).toMatchObject({
            id: 'novo-1', email: 'teste@exemplo.com', whatsapp: '5598999991234',
            stripe_subscription_status: 'trialing', plan_id: 'plano-1', is_active: true,
        })
        expect(wallet).toHaveBeenCalledWith(expect.anything(), 'novo-1', '5598999991234')
        expect(sendText).toHaveBeenCalledWith('suporte', '5598999991234', expect.stringContaining('7 dias'))
    })

    it('número digitado sem o 9 acha o mesmo código e a conta fica guardada com o 9', async () => {
        const res = await POST(req({ ...BODY, whatsapp: '98 9999-1234' }))
        expect(res.status).toBe(200)
        expect(store.upserts.find(u => u.table === 'profiles')?.row).toMatchObject({ whatsapp: '5598999991234' })
        expect(wallet).toHaveBeenCalledWith(expect.anything(), 'novo-1', '5598999991234')
    })

    it('se a boas-vindas falhar, a conta fica criada do mesmo jeito', async () => {
        sendText.mockRejectedValue(new Error('Failed to send message: Bad Request'))
        const res = await POST(req(BODY))
        expect(res.status).toBe(200)
        expect(store.upserts.some(u => u.table === 'profiles')).toBe(true)
    })

    it('sem número de suporte conectado, cria a conta e só não manda boas-vindas', async () => {
        store.rows.whatsapp_instances = []
        const res = await POST(req(BODY))
        expect(res.status).toBe(200)
        expect(sendText).not.toHaveBeenCalled()
    })

    it('e-mail que já tem conta: manda para o login', async () => {
        createUser.mockResolvedValue({
            data: { user: null },
            error: { message: 'A user with this email address has already been registered', code: 'email_exists', status: 422 },
        })
        const res = await POST(req(BODY))
        expect(res.status).toBe(409)
        expect((await res.json()).error).toContain('já está cadastrado')
        expect(store.upserts).toHaveLength(0)
    })

    it('código errado: não cria conta', async () => {
        const res = await POST(req({ ...BODY, code: '000000' }))
        expect(res.status).toBe(400)
        expect(createUser).not.toHaveBeenCalled()
    })

    it('código vencido: não cria conta', async () => {
        store.rows.activation_codes[0].expires_at = new Date(Date.now() - 60_000).toISOString()
        const res = await POST(req(BODY))
        expect(res.status).toBe(400)
        expect(createUser).not.toHaveBeenCalled()
    })
})
