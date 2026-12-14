import { describe, it, expect } from 'vitest'
import { amountInReais, classifyKiwifyPurchase, hasSubscription } from './kiwify-plan'

describe('amountInReais', () => {
    it('entende centavos e reais', () => {
        expect(amountInReais(5999)).toBe(59.99)
        expect(amountInReais('150000')).toBe(1500)
        expect(amountInReais(297)).toBe(297)
        expect(amountInReais(undefined)).toBe(0)
    })
})

describe('hasSubscription', () => {
    it('reconhece assinatura do jeito que a Kiwify manda', () => {
        expect(hasSubscription({ subscription_id: 'abc' })).toBe(true)
        expect(hasSubscription({ Subscription: { id: 'x', plan: { name: 'Mensal' } } })).toBe(true)
        expect(hasSubscription({ Subscription: null, subscription_id: null })).toBe(false)
        expect(hasSubscription({})).toBe(false)
    })
})

describe('classifyKiwifyPurchase', () => {
    it('assinatura vira o plano Completo', () => {
        expect(classifyKiwifyPurchase({ hasSubscription: true, productName: 'CodControl CRM AI', amount: 5999 }))
            .toEqual({ kind: 'assinatura', slug: 'completo' })
    })
    it('assinatura nunca é confundida com a venda do código, mesmo cara', () => {
        expect(classifyKiwifyPurchase({ hasSubscription: true, productName: 'Código do CodControl', amount: 150000 }).kind)
            .toBe('assinatura')
    })
    it('pagamento único com nome de código é a venda do código', () => {
        expect(classifyKiwifyPurchase({ hasSubscription: false, productName: 'Código do CodControl', amount: 5999 }))
            .toEqual({ kind: 'codigo' })
        expect(classifyKiwifyPurchase({ hasSubscription: false, productName: 'Sistema completo', amount: 0 }).kind).toBe('codigo')
    })
    it('pagamento único de R$ 1.500 é a venda do código', () => {
        expect(classifyKiwifyPurchase({ hasSubscription: false, productName: 'Produto', amount: 150000 }).kind).toBe('codigo')
    })
    it('pacote de créditos de IA é recarga (não libera plano nem é venda do código)', () => {
        expect(classifyKiwifyPurchase({ hasSubscription: false, productName: 'Créditos de IA R$ 30', amount: 3000 })).toEqual({ kind: 'creditos' })
        expect(classifyKiwifyPurchase({ hasSubscription: false, productName: 'CREDITO IA 100', amount: 10000 })).toEqual({ kind: 'creditos' })
    })
    it('pagamento único pequeno continua liberando o plano', () => {
        expect(classifyKiwifyPurchase({ hasSubscription: false, productName: 'CodControl CRM AI', amount: 5999 }).kind)
            .toBe('assinatura')
    })
})
