import { describe, it, expect } from 'vitest'
import { templateProblems } from './TabCriarTemplate'

const base = { name: 'aviso_pedido', header: '', samples: {}, buttons: [] as string[] }

describe('templateProblems', () => {
    it('libera modelo completo', () => {
        expect(templateProblems({ ...base, bodyText: 'Olá {{1}}, seu pedido foi recebido.', samples: { 1: 'Maria' } })).toEqual([])
    })
    it('avisa quando falta o exemplo do {{1}}', () => {
        const p = templateProblems({ ...base, bodyText: 'Olá {{1}}, seu pedido foi recebido.' })
        expect(p.join(' ')).toContain('exemplo de {{1}}')
    })
    it('avisa campo no fim da mensagem e botão vazio', () => {
        const p = templateProblems({ ...base, bodyText: 'Seu pedido saiu, {{1}}', samples: { 1: 'Ana' }, buttons: [''] })
        expect(p.some(x => x.includes('não pode começar nem terminar'))).toBe(true)
        expect(p.some(x => x.includes('botão vazio'))).toBe(true)
    })
})
