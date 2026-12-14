import { describe, it, expect } from 'vitest'
import { fetchAll, chunk, PAGE_SIZE } from './fetch-all'

describe('busca em partes (o banco entrega no máximo 1.000 linhas por pedido)', () => {
    it('junta todas as partes até vir uma parte incompleta', async () => {
        const total = 2500
        const asked: Array<[number, number]> = []
        const rows = await fetchAll<number>(async (from, to) => {
            asked.push([from, to])
            const last = Math.min(to, total - 1)
            return { data: Array.from({ length: Math.max(0, last - from + 1) }, (_, i) => from + i), error: null }
        })
        expect(rows).toHaveLength(2500)
        expect(new Set(rows).size).toBe(2500)
        expect(asked).toEqual([[0, 999], [1000, 1999], [2000, 2999]])
    })
    it('exatamente 1.000: pede mais uma parte e para quando vem vazia', async () => {
        let calls = 0
        const rows = await fetchAll<number>(async from => { calls++; return { data: from === 0 ? Array(PAGE_SIZE).fill(1) : [], error: null } })
        expect(rows).toHaveLength(1000)
        expect(calls).toBe(2)
    })
    it('erro do banco: avisa em vez de somar errado', async () => {
        await expect(fetchAll(async () => ({ data: null, error: { message: 'caiu' } }))).rejects.toThrow('caiu')
    })
    it('tem um teto de segurança', async () => {
        let calls = 0
        const rows = await fetchAll<number>(async () => { calls++; return { data: Array(PAGE_SIZE).fill(1), error: null } }, 3000)
        expect(calls).toBe(3)
        expect(rows).toHaveLength(3000)
    })
})

describe('dividir listas', () => {
    it('em pedaços do tamanho pedido', () => {
        expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
        expect(chunk([], 100)).toEqual([])
    })
})
