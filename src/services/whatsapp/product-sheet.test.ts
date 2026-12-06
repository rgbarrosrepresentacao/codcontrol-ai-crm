import { describe, it, expect } from 'vitest';
import { formatProductSheet, isSheetActive, parseBRL, formatBRL, isPromoActive, todayBR, type Product } from './product-sheet';

const base: Product = {
    id: 'p1', user_id: 'u1', campaign_id: 'c1',
    name: 'Escova Secadora X', sku: 'ESX-01', status: 'teste',
    description: 'Escova que seca e alisa ao mesmo tempo.',
    benefits: null,
    regular_price: 197, promo_price: 147,
    offers: [{ label: 'Kit 2 unidades', price: 247 }, { label: '', price: 10 }],
    cost: 38.5, logzz_product_code: 'LZ-SECRET-123',
    payment_terms: 'Pagamento na entrega (dinheiro, Pix ou cartão com o entregador).',
    delivery_regions: null, delivery_time: null, warranty: '90 dias',
    policies: null, availability: null,
    faqs: [{ q: 'Serve para cabelo cacheado?', a: 'Sim, tem 3 temperaturas.' }, { q: 'sem resposta', a: '' }],
    objections: [{ q: 'Tá caro', a: 'Explique que o pagamento é só na entrega.' }],
    approved_arguments: null, approved_proofs: null,
    use_in_ai: true,
};

describe('ficha de produto (P0.3)', () => {
    it('nunca expõe custo nem código Logzz para a IA', () => {
        const sheet = formatProductSheet(base);
        expect(sheet).not.toContain('38');
        expect(sheet).not.toContain('LZ-SECRET-123');
    });

    it('inclui preço promocional, ofertas válidas, FAQ e objeções', () => {
        const sheet = formatProductSheet(base);
        expect(sheet).toContain('FICHA OFICIAL DO PRODUTO: Escova Secadora X');
        expect(sheet).toMatch(/Preço: R\$\s?197,00/);
        expect(sheet).toContain('VALE ESTA FICHA');
        expect(sheet).toMatch(/Kit 2 unidades — R\$\s?247,00/);
        expect(sheet).toContain('Serve para cabelo cacheado?');
        expect(sheet).not.toContain('sem resposta');
        expect(sheet).toContain('"Tá caro"');
    });

    it('marca itens críticos vazios para a IA confirmar, sem inventar', () => {
        const sheet = formatProductSheet(base);
        expect(sheet).toContain('Prazo de entrega: NÃO INFORMADO');
        expect(sheet).toContain('Garantia: 90 dias');
        expect(sheet).not.toContain('Regiões atendidas');
    });

    it('só ativa ficha marcada e não encerrada', () => {
        expect(isSheetActive(base)).toBe(true);
        expect(isSheetActive({ ...base, use_in_ai: false })).toBe(false);
        expect(isSheetActive({ ...base, status: 'encerrado' })).toBe(false);
        expect(isSheetActive({ ...base, status: 'pausado' })).toBe(true);
        expect(isSheetActive(null)).toBe(false);
    });

    it('converte valores em reais', () => {
        expect(parseBRL('97,90')).toBe(97.9);
        expect(parseBRL('R$ 1.297,90')).toBe(1297.9);
        expect(parseBRL('97.9')).toBe(97.9);
        expect(parseBRL('')).toBeNull();
        expect(parseBRL('abc')).toBeNull();
        expect(formatBRL(null)).toBeNull();
    });
});

describe('regra da promoção', () => {
    const now = new Date('2026-12-06T15:00:00Z'); // 06/12 em Brasília

    it('padrão: começa no preço normal e só libera a promoção se o cliente pedir', () => {
        const sheet = formatProductSheet(base, now);
        expect(sheet).toMatch(/Preço: R\$\s?197,00/);
        expect(sheet).toContain('apresente SEMPRE o preço normal primeiro');
        expect(sheet).toContain('Na PRIMEIRA reclamação de preço');
        expect(sheet).toMatch(/Libere o R\$\s?147,00 se o cliente insistir no preço/);
        expect(sheet).toContain('faz um preço melhor');
        expect(sheet).toContain('conduza para fechar o pedido');
        expect(sheet).toMatch(/Nunca ofereça menos que R\$\s?147,00/);
    });

    it('anunciada: pode falar o de/por desde o início, com a data real', () => {
        const sheet = formatProductSheet({ ...base, promo_rule: 'anunciada', promo_ends_at: '2026-12-10' }, now);
        expect(sheet).toMatch(/PROMOÇÃO EM VIGOR \(válida até 10\/12\/2026\): R\$\s?147,00/);
    });

    it('fora do período a promoção não existe para a IA', () => {
        const vencida = { ...base, promo_rule: 'anunciada' as const, promo_ends_at: '2026-12-05' };
        expect(isPromoActive(vencida, now)).toBe(false);
        const sheet = formatProductSheet(vencida, now);
        expect(sheet).not.toContain('147');
        expect(sheet).toContain('Promoção: nenhuma ativa');
        expect(isPromoActive({ ...base, promo_starts_at: '2026-12-07' }, now)).toBe(false);
        expect(isPromoActive({ ...base, promo_starts_at: '2026-12-06', promo_ends_at: '2026-12-06' }, now)).toBe(true);
    });

    it('sem preço normal, o promocional vira o único preço', () => {
        const sheet = formatProductSheet({ ...base, regular_price: null }, now);
        expect(sheet).toMatch(/Preço: R\$\s?147,00/);
        expect(sheet).not.toContain('Libere');
    });

    it('usa a data de Brasília (não a do servidor)', () => {
        expect(todayBR(new Date('2026-12-07T02:30:00Z'))).toBe('2026-12-06');
    });
});
