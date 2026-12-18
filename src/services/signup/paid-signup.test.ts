import { describe, it, expect, vi, beforeEach } from 'vitest'

const sendText = vi.fn()
const sendToAdmin = vi.fn()
vi.mock('@/lib/evolution', () => ({ evolutionApi: { sendTextMessage: (...a: unknown[]) => sendText(...a) } }))
vi.mock('./source-code-sale', () => ({ sendToAdmin: (...a: unknown[]) => sendToAdmin(...a) }))
vi.mock('./signup-code', async (orig) => ({
    ...(await orig<typeof import('./signup-code')>()),
    supportInstance: vi.fn(async () => ({ instance_name: 'suporte' })),
}))

import { paidAccessText, paidOwnerAlertText, welcomePaidBuyer } from './paid-signup'

function fakeDb(opts: { otherEmail?: string | null; resetError?: string } = {}) {
    const reset = vi.fn(async () => ({ error: opts.resetError ? { message: opts.resetError } : null }))
    const q: any = {
        select: () => q, eq: () => q, neq: () => q, limit: () => q,
        maybeSingle: async () => ({ data: opts.otherEmail ? { email: opts.otherEmail } : null }),
    }
    return { db: { auth: { resetPasswordForEmail: reset }, from: () => q } as any, reset }
}

describe('quem paga sem ter conta', () => {
    beforeEach(() => { sendText.mockReset(); sendToAdmin.mockReset(); sendToAdmin.mockResolvedValue(true) })

    it('texto do WhatsApp usa o primeiro nome e o e-mail da compra', () => {
        const t = paidAccessText({ email: 'ana@x.com', name: 'Ana Maria' }, 'https://codcontrolpro.bond')
        expect(t).toContain('Olá, Ana!')
        expect(t).toContain('ana@x.com')
        expect(t).toContain('https://codcontrolpro.bond/forgot-password')
    })

    it('manda e-mail de criar senha, WhatsApp e avisa o dono', async () => {
        sendText.mockResolvedValue({ key: { id: 'm1' } })
        const { db, reset } = fakeDb()
        const r = await welcomePaidBuyer(db, { email: 'ana@x.com', name: 'Ana', phone: '(98) 99999-1234' })
        expect(reset).toHaveBeenCalledWith('ana@x.com', expect.objectContaining({ redirectTo: expect.stringMatching(/\/reset-password$/) }))
        expect(sendText).toHaveBeenCalledWith('suporte', expect.any(String), expect.stringContaining('ana@x.com'))
        expect(r).toEqual({ emailSent: true, whatsappSent: true, otherAccountEmail: null, ownerAlerted: true })
    })

    it('avisa o dono quando o WhatsApp já tem conta com outro e-mail', async () => {
        sendText.mockResolvedValue({ key: { id: 'm1' } })
        const { db } = fakeDb({ otherEmail: 'ana.teste@x.com' })
        const r = await welcomePaidBuyer(db, { email: 'ana@x.com', phone: '98999991234' })
        expect(r.otherAccountEmail).toBe('ana.teste@x.com')
        expect(sendToAdmin.mock.calls[0][1]).toContain('ana.teste@x.com')
    })

    it('sem telefone e com e-mail falhando, não quebra e pede para o dono falar com ela', async () => {
        const { db } = fakeDb({ resetError: 'rate limit' })
        const r = await welcomePaidBuyer(db, { email: 'ana@x.com' })
        expect(sendText).not.toHaveBeenCalled()
        expect(r.emailSent).toBe(false)
        expect(r.whatsappSent).toBe(false)
        expect(sendToAdmin.mock.calls[0][1]).toContain('Fale com ela')
    })

    it('alerta do dono mostra o que saiu e o que não saiu', () => {
        const t = paidOwnerAlertText({ email: 'a@x.com' }, { emailSent: true, whatsappSent: false, otherAccountEmail: null })
        expect(t).toContain('enviado ✅')
        expect(t).toContain('NÃO saiu ❌')
    })
})
