import { describe, it, expect } from 'vitest'
import {
    slugify, validSlug, normalizeWhatsapp, validatePageOrder, ownPhotoUrls, whatsappLink, isPagesHost,
    adminPaidMessage, canMoveStatus, pageUrl, PAGE_PRICE_REAIS, ADJUST_PRICE_REAIS,
} from './rules'

const USER = '11111111-1111-1111-1111-111111111111'
const photo = (u: string) => `https://x.supabase.co/storage/v1/object/public/page-assets/${u}/a.jpg`

describe('preços', () => {
    it('página R$ 100 e ajuste R$ 20', () => {
        expect(PAGE_PRICE_REAIS).toBe(100)
        expect(ADJUST_PRICE_REAIS).toBe(20)
    })
})

describe('slugify / validSlug', () => {
    it('tira acento e símbolo', () => expect(slugify('Body Modelador Diva!')).toBe('body-modelador-diva'))
    it('ç e til', () => expect(slugify('Calção Ação')).toBe('calcao-acao'))
    it('recusa curto e reservado', () => {
        expect(validSlug('ab')).toBe(false)
        expect(validSlug('dashboard')).toBe(false)
        expect(validSlug('whatsapp')).toBe(false)
        expect(validSlug('resina-xtreme')).toBe(true)
    })
    it('recusa traço solto', () => expect(validSlug('-abc')).toBe(false))
})

describe('normalizeWhatsapp', () => {
    it('aceita com DDD', () => expect(normalizeWhatsapp('(98) 99999-0000')).toBe('5598999990000'))
    it('aceita com 55', () => expect(normalizeWhatsapp('+55 98 99999-0000')).toBe('5598999990000'))
    it('recusa curto', () => expect(normalizeWhatsapp('99999')).toBeNull())
})

describe('validatePageOrder', () => {
    const base = { productName: 'Body Modelador', description: 'Body que afina a cintura na hora, paga na entrega.', whatsapp: '98999990000' }
    it('pedido certo', () => {
        const r = validatePageOrder({ ...base, photos: [photo(USER), photo('outra-conta'), 'javascript:alert(1)'] }, USER)
        expect(r.ok).toBe(true)
        if (r.ok) {
            expect(r.order.desired_slug).toBe('body-modelador')
            expect(r.order.whatsapp).toBe('5598999990000')
            expect(r.order.photos).toEqual([photo(USER)])
            expect(r.order.cta_type).toBe('whatsapp')
        }
    })
    it('sem WhatsApp dá erro', () => {
        const r = validatePageOrder({ ...base, whatsapp: '' }, USER)
        expect(r.ok).toBe(false)
    })
    it('link de pagamento precisa ser https', () => {
        expect(validatePageOrder({ ...base, ctaType: 'link', checkoutUrl: 'http://x.com' }, USER).ok).toBe(false)
        const r = validatePageOrder({ ...base, ctaType: 'link', checkoutUrl: 'https://pay.kiwify.com.br/abc' }, USER)
        expect(r.ok && r.order.whatsapp).toBe(null)
    })
    it('descrição curta dá erro', () => expect(validatePageOrder({ ...base, description: 'curto' }, USER).ok).toBe(false))
    it('endereço reservado dá erro', () => expect(validatePageOrder({ ...base, desiredSlug: 'api' }, USER).ok).toBe(false))
    it('id de produto estranho vira null', () => {
        const r = validatePageOrder({ ...base, productId: "1' or 1=1" }, USER)
        expect(r.ok && r.order.product_id).toBe(null)
    })
})

describe('fotos', () => {
    it('só da pasta da própria conta', () => {
        expect(ownPhotoUrls([photo(USER), photo('x')], USER)).toEqual([photo(USER)])
        expect(ownPhotoUrls('nada', USER)).toEqual([])
    })
})

describe('links', () => {
    it('whatsapp com mensagem', () => expect(whatsappLink('5598999990000', 'Olá! Quero saber mais')).toBe('https://wa.me/5598999990000?text=Ol%C3%A1!%20Quero%20saber%20mais'))
    it('endereço da página', () => expect(pageUrl('body')).toBe('https://compramix.online/body'))
    it('domínio das páginas', () => {
        expect(isPagesHost('compramix.online')).toBe(true)
        expect(isPagesHost('www.compramix.online:443')).toBe(true)
        expect(isPagesHost('codcontrolpro.bond')).toBe(false)
        expect(isPagesHost(null)).toBe(false)
    })
})

describe('aviso ao dono', () => {
    it('pedido de página', () => {
        const t = adminPaidMessage({ kind: 'pagina', product_name: 'Body', desired_slug: 'body', price_micros: 100_000_000, highlights: null }, { name: 'Ana', email: 'a@x.com' })
        expect(t).toContain('Pedido de página de venda pago')
        expect(t).toContain('compramix.online/body')
        expect(t).toContain('R$ 100,00')
    })
    it('ajuste mostra o que mudar', () => {
        const t = adminPaidMessage({ kind: 'ajuste', product_name: 'Body', desired_slug: 'body', price_micros: 20_000_000, highlights: 'Trocar foto' }, { name: null, email: null })
        expect(t).toContain('Ajuste de página pago')
        expect(t).toContain('Trocar foto')
    })
})

describe('canMoveStatus', () => {
    it('fila → pronta e cancelado', () => {
        expect(canMoveStatus('na_fila', 'pronta')).toBe(true)
        expect(canMoveStatus('na_fila', 'cancelado')).toBe(true)
    })
    it('pronta não cancela (evita devolver depois de entregue)', () => expect(canMoveStatus('pronta', 'cancelado')).toBe(false))
    it('cancelado não volta', () => expect(canMoveStatus('cancelado', 'na_fila')).toBe(false))
})
