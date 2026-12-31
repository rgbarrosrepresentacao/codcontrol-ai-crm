import { describe, it, expect } from 'vitest'
import { cleanIdea, isIdeaStatus, newIdeaText, IDEA_MAX } from './rules'

describe('menu de ideias', () => {
    it('aceita a ideia sem espaços sobrando e junta linhas em branco repetidas', () => {
        expect(cleanIdea('  Queria um aviso\r\n\r\n\r\n\r\nquando o estoque acabar  ')).toBe('Queria um aviso\n\nquando o estoque acabar')
    })
    it('recusa curta demais, longa demais e o que não é texto', () => {
        expect(cleanIdea('oi')).toBeNull()
        expect(cleanIdea('a'.repeat(IDEA_MAX + 1))).toBeNull()
        expect(cleanIdea(123)).toBeNull()
    })
    it('só aceita os andamentos conhecidos', () => {
        expect(isIdeaStatus('feito')).toBe(true)
        expect(isIdeaStatus('toString')).toBe(false)
        expect(isIdeaStatus('apagada')).toBe(false)
    })
    it('o aviso mostra quem mandou e a ideia inteira', () => {
        const text = newIdeaText({ name: 'Bia', email: 'bia@x.com' }, 'Relatório por vendedora')
        expect(text).toContain('Bia')
        expect(text).toContain('Relatório por vendedora')
        expect(newIdeaText({ email: 'bia@x.com' }, 'x')).toContain('bia@x.com')
    })
})
