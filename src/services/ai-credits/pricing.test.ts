import { describe, it, expect } from 'vitest'
import {
    chatCostUsd, ttsCostUsd, transcriptionCostUsd, usdToCustomerMicros, creditRates, estimate, conversationsFor,
    durationLabel, creditForPayment, formatMicros, reaisToMicros, DEFAULT_COST_PER_CONVERSATION_REAIS,
} from './pricing'

describe('custo de cada uso da IA (dólar)', () => {
    it('resposta do gpt-6-luna: entrada, entrada em cache e saída', () => {
        // 10.000 lidos (2.000 em cache) e 300 escritos
        const usd = chatCostUsd('gpt-6-luna', { prompt_tokens: 10_000, completion_tokens: 300, prompt_tokens_details: { cached_tokens: 2_000 } })
        expect(usd).toBeCloseTo((8_000 * 0.10 + 2_000 * 0.01 + 300 * 0.50) / 1e6, 12)
    })
    it('modelo desconhecido cobra caro (nunca dá prejuízo)', () => {
        expect(chatCostUsd('modelo-novo-x', { prompt_tokens: 1000, completion_tokens: 100 })).toBeGreaterThan(chatCostUsd('gpt-6-luna', { prompt_tokens: 1000, completion_tokens: 100 }))
    })
    it('sem "usage" não cobra', () => {
        expect(chatCostUsd('gpt-6-luna', null)).toBe(0)
    })
    it('voz: cobra pelos tokens que a OpenAI informa (entrada, texto e áudio)', () => {
        const usd = ttsCostUsd(150, { prompt_tokens: 100, completion_tokens: 260, completion_tokens_details: { audio_tokens: 200 } })
        expect(usd).toBeCloseTo((100 * 2.5 + 60 * 10 + 200 * 64) / 1e6, 12)
    })
    it('voz sem "usage": estima pelo tamanho do texto', () => {
        expect(ttsCostUsd(150)).toBeCloseTo((10 * 20 * 64) / 1e6, 12)
    })
    it('transcrição: usa a duração informada; sem ela, estima pelo tamanho', () => {
        expect(transcriptionCostUsd(999_999, 30)).toBeCloseTo(0.5 * 0.0045, 12)
        expect(transcriptionCostUsd(20_000)).toBeCloseTo((10 / 60) * 0.0045, 12)
        expect(transcriptionCostUsd(20_000, null)).toBeCloseTo((10 / 60) * 0.0045, 12)
        expect(transcriptionCostUsd(0)).toBeGreaterThan(0) // mínimo de 1 segundo
    })
})

describe('dólar → reais cobrados do cliente', () => {
    it('aplica câmbio com folga e margem (padrão R$ 6,00 e 30%)', () => {
        const rates = creditRates({})
        expect(rates).toEqual({ usdBrl: 6, margin: 0.3 })
        expect(usdToCustomerMicros(1, rates)).toBe(Math.round(1 * 6 * 1.3 * 1e6))
    })
    it('câmbio e margem vêm do servidor quando configurados', () => {
        expect(creditRates({ AI_CREDIT_USD_BRL: '5.5', AI_CREDIT_MARGIN: '0.5' })).toEqual({ usdBrl: 5.5, margin: 0.5 })
        expect(creditRates({ AI_CREDIT_USD_BRL: 'abc', AI_CREDIT_MARGIN: '-1' })).toEqual({ usdBrl: 6, margin: 0.3 })
    })
    it('nunca cobra zero de um uso que custou algo (mínimo de 1 micro-real)', () => {
        expect(usdToCustomerMicros(1e-12, { usdBrl: 6, margin: 0.3 })).toBe(1)
        expect(usdToCustomerMicros(0)).toBe(0)
    })
    it('conversa típica da Camila fica em centavos', () => {
        // 6 mensagens da cliente × ~13 mil palavras lidas e ~400 escritas por mensagem
        const perMessage = chatCostUsd('gpt-6-luna', { prompt_tokens: 13_000, completion_tokens: 400 })
        const reais = usdToCustomerMicros(perMessage * 6) / 1e6
        expect(reais).toBeLessThan(DEFAULT_COST_PER_CONVERSATION_REAIS)
        expect(reais).toBeGreaterThan(0.01)
    })
})

describe('estimativa que aparece na tela de recarga', () => {
    it('sem histórico usa a estimativa padrão', () => {
        const est = estimate(null)
        expect(est.fromOwnHistory).toBe(false)
        expect(est.costPerConversationReais).toBe(DEFAULT_COST_PER_CONVERSATION_REAIS)
        expect(conversationsFor(30, est)).toBe(300)
    })
    it('com 20+ conversas usa a média do próprio cliente', () => {
        const est = estimate({ spentMicros: reaisToMicros(2.4), conversations: 40, days: 14 })
        expect(est.fromOwnHistory).toBe(true)
        expect(est.costPerConversationReais).toBeCloseTo(0.06, 6)
        expect(est.conversationsPerDay).toBeCloseTo(40 / 14, 6)
        expect(conversationsFor(30, est)).toBe(500)
    })
    it('com poucas conversas ainda não confia na média', () => {
        expect(estimate({ spentMicros: reaisToMicros(1), conversations: 5, days: 14 }).fromOwnHistory).toBe(false)
    })
    it('quanto tempo dura, em palavras simples', () => {
        const est = estimate(null) // R$ 0,10 por conversa → R$ 30 = 300 conversas
        expect(durationLabel(30, est, 5)).toBe('uns 2 meses')
        expect(durationLabel(30, est, 10)).toBe('mais de 1 mês')
        expect(durationLabel(30, est, 20)).toBe('umas 2 semanas')
        expect(durationLabel(30, est, 30)).toBe('uns 10 dias')
        expect(durationLabel(30, est, 0)).toBe('')
        expect(durationLabel(100, est, 0.2)).toBe('mais de 2 anos')
        expect(durationLabel(30, est, 0.5)).toBe('mais de 1 ano')
    })
})

describe('recarga paga → crédito', () => {
    const packs = [30, 50, 100]
    it('entra o valor do pacote (juros do parcelamento não viram crédito)', () => {
        expect(creditForPayment(30, packs)).toBe(30)
        expect(creditForPayment(33.9, packs)).toBe(30)
        expect(creditForPayment(52.1, packs)).toBe(50)
        expect(creditForPayment(100, packs)).toBe(100)
        expect(creditForPayment(99.6, packs)).toBe(100)
    })
    it('valor fora dos pacotes vira crédito do valor pago, arredondado para baixo', () => {
        expect(creditForPayment(20.9, packs)).toBe(20)
    })
    it('mostra o saldo em reais', () => {
        expect(formatMicros(reaisToMicros(12.34))).toBe('R$ 12,34')
        expect(formatMicros(4000)).toBe('menos de R$ 0,01')
    })
})
