import { describe, it, expect } from 'vitest';
import { formatProductSheet, isSheetActive, parseBRL, formatBRL, isPromoActive, todayBR, parseOptionList, matchesOption, checkoutLinks, saleModeOf, type Product } from './product-sheet';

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
        expect(sheet).toContain('Na PRIMEIRA reclamação de preço ou PRIMEIRO pedido de desconto');
        expect(sheet).toContain('conseguindo uma condição especial, ela já fecha o pedido');
        expect(sheet).toMatch(/Libere o R\$\s?147,00 se ela insistir no preço ou pedir desconto de novo/);
        expect(sheet).toContain('se estiver desistindo da compra');
        expect(sheet).toContain('conduza para fechar o pedido');
        expect(sheet).toMatch(/Nunca ofereça menos que R\$\s?147,00/);
    });

    it('aceita o valor que a cliente oferece entre a promoção e o preço normal', () => {
        const sheet = formatProductSheet(base, now);
        expect(sheet).toMatch(/OFERTA DA CLIENTE: .* de R\$\s?147,00 até R\$\s?197,00, aceite o valor DELA/);
        expect(sheet).toMatch(/abaixo de R\$\s?147,00, ofereça R\$\s?147,00/);
    });

    it('promoção anunciada não ganha a regra de oferta da cliente', () => {
        expect(formatProductSheet({ ...base, promo_rule: 'anunciada' }, now)).not.toContain('OFERTA DA CLIENTE');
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

describe('tamanhos e cores', () => {
    const roupa = { ...base, sizes: 'P, M, G, GG', colors: 'Preto; Nude', size_guide: null };

    it('ficha lista só os tamanhos e cores cadastrados e pede para confirmar no pedido', () => {
        const sheet = formatProductSheet(roupa);
        expect(sheet).toContain('Tamanhos disponíveis: P, M, G, GG. Ofereça SOMENTE estes tamanhos.');
        expect(sheet).toContain('Cores disponíveis: Preto, Nude.');
        expect(sheet).toContain('NUNCA indique tamanho pelo peso');
        expect(sheet).toContain('confirme o tamanho e a cor antes do resumo');
    });
    it('com tabela de medidas, a IA usa a tabela', () => {
        const sheet = formatProductSheet({ ...roupa, size_guide: 'M veste 40-42' });
        expect(sheet).toContain('Tabela de medidas / como escolher o tamanho: M veste 40-42');
        expect(sheet).not.toContain('NUNCA indique tamanho pelo peso');
    });
    it('produto sem tamanho e cor não ganha essas linhas', () => {
        expect(formatProductSheet(base)).not.toContain('Tamanhos disponíveis');
    });
    it('lê a lista e reconhece a escolha da cliente', () => {
        expect(parseOptionList('P, M; G / GG, P')).toEqual(['P', 'M', 'G', 'GG']);
        expect(matchesOption('Tamanho M, cor preta', ['P', 'M'])).toBe(true);
        expect(matchesOption('preto', ['P', 'M'])).toBe(false);
        expect(matchesOption('Nude', ['Preto', 'Nude'])).toBe(true);
        expect(matchesOption('Cor: AZUL', ['Preto', 'Nude'])).toBe(false);
        expect(matchesOption('Rosa Claro', ['Rosa claro'])).toBe(true);
        expect(matchesOption(null, ['P'])).toBe(false);
    });
});

describe('venda por link', () => {
    const linkProduct: Product = {
        ...base,
        sale_mode: 'link',
        checkout_url: 'https://pay.kiwify.com.br/Geral',
        offers: [{ label: 'Kit 2', price: 179.99, link: 'https://pay.kiwify.com.br/Kit2' }, { label: 'Kit 3', price: 239.99 }],
        delivery_cities: 'São Luís - MA',
        sizes: 'P, M',
    };

    it('mostra os links e não fala de entrega, CEP nem resumo', () => {
        const s = formatProductSheet(linkProduct);
        expect(s).toContain('COMO COMPRAR: pelo LINK DE PAGAMENTO');
        expect(s).toMatch(/Kit 2 — R\$\s179,99 — link de pagamento: https:\/\/pay\.kiwify\.com\.br\/Kit2/);
        expect(s).toContain('Link de pagamento (quando ela não escolher uma oferta específica): https://pay.kiwify.com.br/Geral');
        expect(s).toContain('ANTES DE MANDAR O LINK');
        expect(s).not.toContain('ENTREGA SÓ EM ALGUMAS CIDADES');
        expect(s).not.toContain('Resumo do pedido');
        expect(checkoutLinks(linkProduct)).toEqual(['https://pay.kiwify.com.br/Geral', 'https://pay.kiwify.com.br/Kit2']);
        expect(saleModeOf(linkProduct)).toBe('link');
    });

    it('sem link cadastrado, a IA não manda link nenhum', () => {
        const s = formatProductSheet({ ...linkProduct, checkout_url: null, offers: [] });
        expect(s).toContain('NENHUM LINK CADASTRADO');
    });

    it('produto de entrega continua igual (link de oferta é ignorado)', () => {
        const cod = { ...linkProduct, sale_mode: 'entrega' as const };
        const s = formatProductSheet(cod);
        expect(s).not.toContain('COMO COMPRAR');
        expect(s).not.toContain('link de pagamento');
        expect(s).toContain('ENTREGA SÓ EM ALGUMAS CIDADES');
        expect(formatProductSheet({ ...base })).toBe(formatProductSheet({ ...base, sale_mode: null }));
    });
});
