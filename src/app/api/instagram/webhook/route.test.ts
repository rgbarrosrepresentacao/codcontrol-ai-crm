import { createHmac } from 'node:crypto'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { NextRequest } from 'next/server'
import { fakeWebhookDb, NETWORK_DOWN, READ_ONLY } from '@/test-utils/fake-webhook-db'

let db: ReturnType<typeof fakeWebhookDb>
const runQueue = vi.fn()

vi.mock('@/lib/supabase-admin', () => ({ getSupabaseAdmin: () => db.client }))

import { POST } from './route'

const SECRET = 'segredo-de-teste'
const sentAt = Date.now()
const dm = (mid: string, text: string) =>
    ({ sender: { id: 'cliente-teste' }, recipient: { id: 'conta-teste' }, timestamp: sentAt, message: { mid, text } })

/** Um aviso assinado como o Instagram manda. */
function delivery(...messaging: ReturnType<typeof dm>[]): NextRequest {
    const raw = JSON.stringify({ object: 'instagram', entry: [{ id: 'conta-teste', messaging }] })
    const signature = 'sha256=' + createHmac('sha256', SECRET).update(raw).digest('hex')
    return { text: async () => raw, headers: new Headers({ 'x-hub-signature-256': signature }) } as unknown as NextRequest
}

beforeEach(() => {
    db = fakeWebhookDb({ id: 'inst-1', user_id: 'dono-teste', instance_name: 'ig_teste', status: 'connected', meta_config: {} })
    vi.stubEnv('INSTAGRAM_APP_SECRET', SECRET)
    runQueue.mockReset().mockResolvedValue(new Response())
    vi.stubGlobal('fetch', runQueue)
    vi.spyOn(console, 'log').mockImplementation(() => undefined)
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

describe('aviso do Direct do Instagram quando o banco falha', () => {
    it('não gravou na fila: responde 500 e, no reenvio da Meta, a mensagem entra', async () => {
        db.state.failing.set('mid.A', NETWORK_DOWN)
        const first = await POST(delivery(dm('mid.A', 'oi')))
        expect(first.status).toBe(500)
        expect(db.queued()).toEqual([])
        expect(runQueue).not.toHaveBeenCalled()

        db.state.failing.clear()
        const resend = await POST(delivery(dm('mid.A', 'oi')))
        expect(resend.status).toBe(200)
        expect(db.queued()).toEqual(['mid.A'])
    })

    it('falha no meio do lote: o resto entra na hora e não duplica no reenvio', async () => {
        db.state.failing.set('mid.B', READ_ONLY)
        const batch = () => delivery(dm('mid.A', 'quero'), dm('mid.B', 'duas'), dm('mid.C', 'unidades'))

        expect((await POST(batch())).status).toBe(500)
        expect(db.queued()).toEqual(['mid.A', 'mid.C'])
        expect(runQueue).toHaveBeenCalledTimes(1)

        db.state.failing.clear()
        expect((await POST(batch())).status).toBe(200)
        expect(db.queued()).toEqual(['mid.A', 'mid.C', 'mid.B'])
    })

    it('mensagem que já estava na fila continua respondendo 200', async () => {
        await POST(delivery(dm('mid.A', 'oi')))
        const again = await POST(delivery(dm('mid.A', 'oi')))
        expect(again.status).toBe(200)
        expect(db.queued()).toEqual(['mid.A'])
    })

    it('banco fora do ar na busca da conta: responde 500', async () => {
        db.state.lookupError = NETWORK_DOWN
        expect((await POST(delivery(dm('mid.A', 'oi')))).status).toBe(500)
        expect(db.queued()).toEqual([])
    })
})
