import { describe, it, expect } from 'vitest'
import { amountInReais, checkoutCode, detectPlanSlug, type PlanRow } from './kiwify-plan'

const plans: PlanRow[] = [
    { slug: 'basico', kiwify_product_id: null, kiwify_checkout_url: 'https://pay.kiwify.com.br/3TM6aEC' },
    { slug: 'pro', kiwify_product_id: null, kiwify_checkout_url: 'https://pay.kiwify.com.br/ZuTZPsY' },
    { slug: 'agencia', kiwify_product_id: 'prod-ag', kiwify_checkout_url: 'https://pay.kiwify.com.br/oq7PYnd' },
]

describe('checkoutCode', () => {
    it('pega o código do fim do link', () => {
        expect(checkoutCode('https://pay.kiwify.com.br/3TM6aEC')).toBe('3TM6aEC')
        expect(checkoutCode('https://pay.kiwify.com.br/3TM6aEC/?afid=9')).toBe('3TM6aEC')
        expect(checkoutCode('ZuTZPsY')).toBe('ZuTZPsY')
        expect(checkoutCode('')).toBe('')
        expect(checkoutCode(null)).toBe('')
    })
})

describe('amountInReais', () => {
    it('entende centavos e reais', () => {
        expect(amountInReais(9700)).toBe(97)
        expect(amountInReais(12000)).toBe(120)
        expect(amountInReais(5900)).toBe(59)
        expect(amountInReais(297)).toBe(297)
        expect(amountInReais('29700')).toBe(297)
        expect(amountInReais(undefined)).toBe(0)
    })
})

describe('detectPlanSlug', () => {
    it('usa o produto cadastrado primeiro', () => {
        expect(detectPlanSlug({ productId: 'prod-ag', amount: 9700, plans })).toEqual({ slug: 'agencia', via: 'produto' })
    })
    it('usa o link de pagamento', () => {
        expect(detectPlanSlug({ checkoutLink: 'ZuTZPsY', amount: 9700, plans }).slug).toBe('pro')
        expect(detectPlanSlug({ checkoutLink: '3TM6aEC', amount: 29700, plans }).slug).toBe('basico')
    })
    it('reconhece os links antigos da página inicial', () => {
        expect(detectPlanSlug({ checkoutLink: 'i7DjjOL', plans }).slug).toBe('basico')
        expect(detectPlanSlug({ checkoutLink: 'unGMIpe', plans }).slug).toBe('pro')
    })
    it('usa o nome quando não há link', () => {
        expect(detectPlanSlug({ planName: 'Plano Pro', plans }).slug).toBe('pro')
        expect(detectPlanSlug({ planName: 'Agência anual', plans }).slug).toBe('agencia')
    })
    it('usa o valor por último', () => {
        expect(detectPlanSlug({ amount: 5900, plans }).slug).toBe('basico')
        expect(detectPlanSlug({ amount: 9700, plans }).slug).toBe('basico')
        expect(detectPlanSlug({ amount: 12000, plans }).slug).toBe('pro')
        expect(detectPlanSlug({ amount: 29700, plans }).slug).toBe('pro')
        expect(detectPlanSlug({ amount: 100000, plans }).slug).toBe('agencia')
        expect(detectPlanSlug({ plans }).slug).toBe('basico')
    })
    it('"produto" com nome genérico não vira Pro por engano', () => {
        expect(detectPlanSlug({ planName: 'CodControl CRM AI', amount: 9700, plans }).slug).toBe('basico')
    })
})
