import { describe, expect, it, vi } from 'vitest'

const push = vi.fn()
const toAdmin = vi.fn()
vi.mock('@/services/push/push', () => ({ notifyUser: (...a: unknown[]) => push(...a) }))
vi.mock('./source-code-sale', () => ({ sendToAdmin: (...a: unknown[]) => toAdmin(...a) }))

import { alertNewSignup, alertPaidAccount } from './signup-alert'

const account = { userId: 'u1', name: 'Maria Teste', email: 'maria@exemplo.com', whatsapp: '5511999990000' }
const db = (admin: unknown) => {
    const chain: Record<string, unknown> = {}
    for (const m of ['from', 'select', 'eq', 'not', 'limit']) chain[m] = () => chain
    chain.maybeSingle = async () => ({ data: admin })
    return chain as never
}

describe('alertNewSignup', () => {
    it('avisa no aplicativo e no WhatsApp do dono', async () => {
        await alertNewSignup(db({ id: 'adm' }), account)
        expect(push).toHaveBeenCalledWith('adm', 'alert', expect.objectContaining({ tag: 'signup-u1' }))
        expect(toAdmin).toHaveBeenCalledWith(expect.anything(), expect.stringContaining('maria@exemplo.com'))
    })
    it('avisa quando alguém paga', async () => {
        toAdmin.mockClear()
        await alertPaidAccount(db({ id: 'adm' }), { userId: 'u2', email: 'joao@exemplo.com' })
        expect(push).toHaveBeenLastCalledWith('adm', 'alert', expect.objectContaining({ tag: 'paid-u2' }))
        expect(toAdmin).toHaveBeenCalledWith(expect.anything(), expect.stringContaining('joao@exemplo.com'))
    })
    it('falha no aviso do aplicativo não impede o WhatsApp', async () => {
        toAdmin.mockClear()
        push.mockRejectedValueOnce(new Error('x'))
        await expect(alertNewSignup(db({ id: 'adm' }), account)).resolves.toBeUndefined()
        expect(toAdmin).toHaveBeenCalledOnce()
    })
})
