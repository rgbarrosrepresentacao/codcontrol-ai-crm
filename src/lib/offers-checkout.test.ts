import { describe, it, expect } from 'vitest'
import { checkoutLink, withAffiliate } from './offers'

describe('link de pagamento da Kiwify', () => {
    const url = 'https://pay.kiwify.com.br/AACHcKB'
    it('preenche e-mail e nome da conta', () => {
        expect(checkoutLink(url, { email: 'ana@x.com', name: 'Ana Maria' })).toBe(`${url}?email=ana%40x.com&name=Ana%20Maria`)
    })
    it('junta afiliado, e-mail e nome', () => {
        expect(withAffiliate(url, 'af1', { email: 'a@x.com' })).toBe(`${url}?afid=af1&email=a%40x.com`)
    })
    it('sem dados, devolve o link como está', () => {
        expect(checkoutLink(url)).toBe(url)
        expect(withAffiliate(url, null)).toBe(url)
    })
    it('ignora e-mail inválido, nome que é e-mail e link interno', () => {
        expect(checkoutLink(url, { email: 'semarroba', name: 'a@x.com' })).toBe(url)
        expect(checkoutLink('/dashboard/planos', { email: 'a@x.com' })).toBe('/dashboard/planos')
    })
    it('usa & quando o link já tem ?', () => {
        expect(checkoutLink(`${url}?x=1`, { email: 'a@x.com' })).toBe(`${url}?x=1&email=a%40x.com`)
    })
})
