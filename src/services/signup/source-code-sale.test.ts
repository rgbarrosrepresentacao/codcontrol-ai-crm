import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/evolution', () => ({ evolutionApi: { sendTextMessage: vi.fn() } }))

import { sourceCodeSaleText } from './source-code-sale'

describe('sourceCodeSaleText', () => {
    it('venda aprovada traz os dados de quem comprou e o valor', () => {
        const t = sourceCodeSaleText('aprovada', { name: 'Ana Lima', email: 'ana@exemplo.com', phone: '11999990000' }, '150000')
        expect(t).toContain('Venda do código do CodControl!')
        expect(t).toContain('Ana Lima')
        expect(t).toContain('ana@exemplo.com')
        expect(t).toContain('1.500,00')
        expect(t).toContain('combinar a instalação')
    })
    it('estorno avisa para não entregar', () => {
        const t = sourceCodeSaleText('estornada', {}, 0)
        expect(t).toContain('estornada')
        expect(t).toContain('Não entregue o código')
        expect(t).toContain('Não informado')
    })
})
