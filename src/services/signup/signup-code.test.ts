import { describe, it, expect, vi, beforeEach } from 'vitest'

const sendText = vi.fn()
vi.mock('@/lib/evolution', () => ({ evolutionApi: { sendTextMessage: (...a: unknown[]) => sendText(...a) } }))

import { sendSignupCode, sendSignupWelcome, signupCodeText, signupWelcomeText, signupWhatsApp, supportInstance } from './signup-code'

type Rows = Record<string, any[]>

/** Banco falso: guarda os filtros e devolve as linhas da tabela que passam neles. */
function fakeDb(rows: Rows) {
    return {
        from(table: string) {
            const filters: Array<(r: any) => boolean> = []
            const q: any = {
                select: () => q,
                eq: (k: string, v: unknown) => { filters.push(r => r[k] === v); return q },
                in: (k: string, v: unknown[]) => { filters.push(r => v.includes(r[k])); return q },
                order: (k: string) => { q._order = k; return q },
                limit: () => q,
                maybeSingle: async () => {
                    let list = (rows[table] || []).filter(r => filters.every(f => f(r)))
                    if (q._order) list = [...list].sort((a, b) => String(a[q._order]).localeCompare(String(b[q._order])))
                    return { data: list[0] || null }
                },
                then: (res: any) => res({ data: (rows[table] || []).filter(r => filters.every(f => f(r))) }),
            }
            return q
        },
    } as any
}

const base: Rows = {
    profiles: [{ id: 'admin', is_admin: true }, { id: 'amigo', is_admin: false }],
    whatsapp_instances: [
        { user_id: 'admin', instance_name: 'oficial', provider_type: 'META', status: 'connected', created_at: '2026-12-06' },
        { user_id: 'amigo', instance_name: 'evo-amigo', provider_type: 'EVOLUTION', status: 'connected', created_at: '2026-01-01' },
        { user_id: 'admin', instance_name: 'suporte', provider_type: 'EVOLUTION', status: 'connected', created_at: '2026-12-04' },
    ],
}

beforeEach(() => { sendText.mockReset() })

describe('supportInstance', () => {
    it('escolhe a Evolution do administrador, nunca a Meta nem o número de outra conta', async () => {
        expect(await supportInstance(fakeDb(base))).toEqual({ instance_name: 'suporte' })
    })
    it('sem Evolution conectada do administrador → nada', async () => {
        const rows = { ...base, whatsapp_instances: base.whatsapp_instances.map(w => w.instance_name === 'suporte' ? { ...w, status: 'disconnected' } : w) }
        expect(await supportInstance(fakeDb(rows))).toBeNull()
    })
})

describe('signupCodeText', () => {
    it('traz o código e o primeiro nome', () => {
        const t = signupCodeText('123456', 'João da Silva')
        expect(t).toContain('Olá, João!')
        expect(t).toContain('*123456*')
        expect(t).toContain('10 minutos')
    })
    it('funciona sem nome', () => {
        expect(signupCodeText('123456', '')).toMatch(/^Olá! 👋/)
    })
})

describe('sendSignupCode', () => {
    it('manda pelo número de suporte', async () => {
        sendText.mockResolvedValue({ key: { id: 'abc' } })
        const r = await sendSignupCode(fakeDb(base), '5511999990000', '654321', 'Ana')
        expect(r).toEqual({ ok: true })
        expect(sendText).toHaveBeenCalledWith('suporte', '5511999990000', expect.stringContaining('654321'))
    })
    it('celular de fora de SP/RJ/ES vai só com os dígitos, para a Evolution achar o WhatsApp sem o 9 a mais', async () => {
        sendText.mockResolvedValue({ key: { id: 'abc' } })
        const r = await sendSignupCode(fakeDb(base), '5598999991234', '654321', 'Ana')
        expect(r).toEqual({ ok: true })
        expect(sendText).toHaveBeenCalledWith('suporte', '5598999991234', expect.any(String))
        expect(String(sendText.mock.calls.at(-1)?.[1])).not.toContain('@')
    })
    it('Evolution falhou → erro amigável', async () => {
        sendText.mockImplementation(async () => { throw new Error('down') })
        const r = await sendSignupCode(fakeDb(base), '5511999990000', '654321', 'Ana')
        expect(r.ok).toBe(false)
        if (!r.ok) expect(r.status).toBe(502)
    })
    it('sem número de suporte → fora do ar, sem tentar enviar', async () => {
        const r = await sendSignupCode(fakeDb({ ...base, whatsapp_instances: [] }), '5511999990000', '654321', 'Ana')
        expect(r.ok).toBe(false)
        if (!r.ok) expect(r.status).toBe(503)
        expect(sendText).not.toHaveBeenCalled()
    })
})

describe('sendSignupWelcome', () => {
    it('manda as boas-vindas pelo número de suporte, só com os dígitos', async () => {
        sendText.mockResolvedValue({ key: { id: 'w1' } })
        expect(await sendSignupWelcome(fakeDb(base), '5598999991234')).toBe(true)
        expect(sendText).toHaveBeenCalledWith('suporte', '5598999991234', signupWelcomeText())
        expect(signupWelcomeText()).toContain('7 dias')
    })
    it('se a Evolution falhar, devolve falso sem quebrar', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
        sendText.mockImplementation(async () => { throw new Error('Bad Request') })
        expect(await sendSignupWelcome(fakeDb(base), '5598999991234')).toBe(false)
        warn.mockRestore()
    })
    it('sem número de suporte conectado, não tenta enviar', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
        expect(await sendSignupWelcome(fakeDb({ ...base, whatsapp_instances: [] }), '5598999991234')).toBe(false)
        expect(sendText).not.toHaveBeenCalled()
        warn.mockRestore()
    })
})

describe('signupWhatsApp (número do cadastro sempre do mesmo jeito)', () => {
    it('celular com ou sem o 9 vira o mesmo número, com o 9', () => {
        for (const typed of ['98 99999-1234', '98 9999-1234', '+55 98 99999-1234', '55 98 9999-1234', '(98) 9 9999-1234', '0 98 99999-1234']) {
            expect(signupWhatsApp(typed)).toBe('5598999991234')
        }
    })
    it('fixo (começa com 2 a 5) fica como está', () => {
        expect(signupWhatsApp('(11) 3333-4444')).toBe('551133334444')
        expect(signupWhatsApp('55 11 3333-4444')).toBe('551133334444')
    })
    it('DDD 55 (RS) digitado sem o código do país ganha o 55 do Brasil', () => {
        expect(signupWhatsApp('55 99999-1234')).toBe('5555999991234')
        expect(signupWhatsApp('+55 55 99999-1234')).toBe('5555999991234')
    })
})
