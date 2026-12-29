import { createHmac } from 'node:crypto'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { NextRequest } from 'next/server'
import { fakeWebhookDb, NETWORK_DOWN, READ_ONLY } from '@/test-utils/fake-webhook-db'

let db: ReturnType<typeof fakeWebhookDb>
const runQueue = vi.fn()

vi.mock('@/lib/supabase-admin', () => ({ getSupabaseAdmin: () => db.client }))

import { POST } from './route'

const SECRET = 'segredo-de-teste'
const sentAt = String(Math.floor(Date.now() / 1000))
const text = (id: string | undefined, body: string) =>
    ({ id, from: '5500000000000', timestamp: sentAt, type: 'text', text: { body } })

/** Um aviso assinado como a Meta manda. */
function delivery(...messages: ReturnType<typeof text>[]): NextRequest {
    const raw = JSON.stringify({ entry: [{ id: 'waba-teste', changes: [{ value: { metadata: { phone_number_id: 'tel-1' }, messages } }] }] })
    const signature = 'sha256=' + createHmac('sha256', SECRET).update(raw).digest('hex')
    return { text: async () => raw, headers: new Headers({ 'x-hub-signature-256': signature }) } as unknown as NextRequest
}

beforeEach(() => {
    db = fakeWebhookDb({ instance_name: 'oficial-teste', meta_app_secret_encrypted: null, meta_access_token_encrypted: null })
    vi.stubEnv('META_APP_SECRET', SECRET)
    runQueue.mockReset().mockResolvedValue(new Response())
    vi.stubGlobal('fetch', runQueue)
    vi.spyOn(console, 'log').mockImplementation(() => undefined)
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

describe('aviso do WhatsApp oficial quando o banco falha', () => {
    it('não gravou na fila: responde 500 e, no reenvio da Meta, a mensagem entra', async () => {
        db.state.failing.set('wamid.A', NETWORK_DOWN)
        const first = await POST(delivery(text('wamid.A', 'oi')))
        expect(first.status).toBe(500)
        expect(db.queued()).toEqual([])
        expect(runQueue).not.toHaveBeenCalled()

        db.state.failing.clear()
        const resend = await POST(delivery(text('wamid.A', 'oi')))
        expect(resend.status).toBe(200)
        expect(db.queued()).toEqual(['wamid.A'])
    })

    it('falha no meio do lote: o resto entra na hora e não duplica no reenvio', async () => {
        db.state.failing.set('wamid.B', READ_ONLY)
        const batch = () => delivery(text('wamid.A', 'quero'), text('wamid.B', 'duas'), text('wamid.C', 'unidades'))

        expect((await POST(batch())).status).toBe(500)
        expect(db.queued()).toEqual(['wamid.A', 'wamid.C'])
        expect(runQueue).toHaveBeenCalledTimes(1)

        db.state.failing.clear()
        expect((await POST(batch())).status).toBe(200)
        expect(db.queued()).toEqual(['wamid.A', 'wamid.C', 'wamid.B'])
    })

    it('mensagem que já estava na fila continua respondendo 200', async () => {
        await POST(delivery(text('wamid.A', 'oi')))
        const again = await POST(delivery(text('wamid.A', 'oi')))
        expect(again.status).toBe(200)
        expect(db.queued()).toEqual(['wamid.A'])
    })

    it('mensagem sem código da Meta ganha o mesmo código no reenvio', async () => {
        vi.useFakeTimers({ now: Date.now() })
        await POST(delivery(text(undefined, 'oi')))
        vi.advanceTimersByTime(60_000)
        await POST(delivery(text(undefined, 'oi')))
        expect(db.queued()).toHaveLength(1)
    })

    it('banco fora do ar na busca do número: responde 500', async () => {
        db.state.lookupError = NETWORK_DOWN
        expect((await POST(delivery(text('wamid.A', 'oi')))).status).toBe(500)
        expect(db.queued()).toEqual([])
    })
})
