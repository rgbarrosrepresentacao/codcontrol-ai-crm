import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { NextRequest } from 'next/server'
import { FakeQuery, fakeStore, type FakeStore } from '@/test-utils/fake-supabase'

let store: FakeStore
const sendText = vi.fn()

vi.mock('@/lib/evolution', () => ({ evolutionApi: { sendTextMessage: (...a: unknown[]) => sendText(...a) } }))
vi.mock('@/lib/supabase-admin', () => ({
    getSupabaseAdmin: () => ({ from: (table: string) => new FakeQuery(store, table) }),
}))

import { POST } from './route'

const req = (body: unknown) => ({ json: async () => body }) as unknown as NextRequest

beforeEach(() => {
    store = fakeStore({
        profiles: [
            { id: 'admin', is_admin: true },
            { id: 'ja-testou', whatsapp: '5598999991234', stripe_subscription_status: 'trialing' },
        ],
        whatsapp_instances: [
            { user_id: 'admin', instance_name: 'suporte', provider_type: 'EVOLUTION', status: 'connected', created_at: '2026-12-04' },
        ],
        activation_codes: [],
    })
    sendText.mockReset().mockResolvedValue({ key: { id: 'codigo' } })
    vi.spyOn(console, 'log').mockImplementation(() => undefined)
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('envio do código de cadastro', () => {
    it('número digitado sem o 9: o código é guardado e enviado com o 9', async () => {
        const res = await POST(req({ whatsapp: '97 9999-1234', email: 'Ana@Exemplo.com', name: 'Ana' }))
        expect(res.status).toBe(200)
        const saved = store.inserts.find(i => i.table === 'activation_codes')?.row
        expect(saved).toMatchObject({ whatsapp: '5597999991234', email: 'ana@exemplo.com', used: false })
        expect(sendText).toHaveBeenCalledWith('suporte', '5597999991234', expect.stringContaining(String(saved?.code)))
    })

    it('WhatsApp que já ganhou o teste não recebe outro código, com ou sem o 9', async () => {
        for (const typed of ['98 99999-1234', '98 9999-1234', '+55 98 9999-1234']) {
            const res = await POST(req({ whatsapp: typed, email: 'outra@exemplo.com', name: 'Outra' }))
            expect(res.status).toBe(409)
            expect((await res.json()).error).toContain('já está associado')
        }
        expect(store.inserts).toHaveLength(0)
        expect(sendText).not.toHaveBeenCalled()
    })
})
