import { describe, expect, it } from 'vitest'
import { affiliateFromInput, affiliateFromQuery, affiliateLink, rememberAffiliate, storedAffiliate } from './affiliate'

const memory = () => {
    const data = new Map<string, string>()
    return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v) } }
}

describe('código de afiliado', () => {
    it('lê o afid da Kiwify ou o ref do endereço', () => {
        expect(affiliateFromQuery('?afid=2ksYVDe8&src=instagram')).toBe('2ksYVDe8')
        expect(affiliateFromQuery('plan=completo&ref=Abc12345')).toBe('Abc12345')
        expect(affiliateFromQuery('?afid=<script>')).toBeNull()
    })

    it('entende o que o afiliado colou', () => {
        expect(affiliateFromInput(' https://pay.kiwify.com.br/AACHcKB?afid=2ksYVDe8 ')).toBe('2ksYVDe8')
        expect(affiliateFromInput('https://kiwify.app/9PsvYI7?afid=2ksYVDe8')).toBe('2ksYVDe8')
        expect(affiliateFromInput('2ksYVDe8')).toBe('2ksYVDe8')
        expect(affiliateFromInput('https://kiwify.app/abc1234')).toBeNull()
        expect(affiliateFromInput('quero ganhar dinheiro')).toBeNull()
        expect(affiliateLink('2ksYVDe8', 'https://codcontrolpro.bond')).toBe('https://codcontrolpro.bond/?afid=2ksYVDe8')
    })

    it('guarda o último clique até a pessoa criar a conta', () => {
        const store = memory()
        rememberAffiliate('?afid=primeiro1', store)
        rememberAffiliate('?afid=segundo22', store)
        rememberAffiliate('?plan=completo', store)
        expect(storedAffiliate(store)).toBe('segundo22')
        expect(storedAffiliate(memory())).toBeNull()
    })
})
