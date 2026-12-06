import { describe, it, expect } from 'vitest';
import { CONDUCT_GUARD, HUMAN_SALES_GUARD, ORDER_CLOSING_GUARD } from './constants';
import { formatProductSheet, type Product } from '@/services/whatsapp/product-sheet';

describe('regras da vendedora (teste de 06/12)', () => {
    it('proíbe "vou verificar / um momento" (a IA não volta sozinha depois)', () => {
        expect(CONDUCT_GUARD).toContain('NUNCA diga "vou verificar", "um momento"');
        expect(CONDUCT_GUARD).not.toContain('diga que vai confirmar com a equipe');
    });

    it('proíbe inventar próximos passos como "a equipe vai entrar em contato"', () => {
        expect(CONDUCT_GUARD).toContain('não invente o que vai acontecer depois');
        expect(ORDER_CLOSING_GUARD).toContain('Não prometa ligação, contato da equipe nem rastreio');
    });

    it('coleta os dados aos poucos, nunca como formulário', () => {
        expect(ORDER_CLOSING_GUARD).toContain('no máximo 2 dados por mensagem');
        expect(ORDER_CLOSING_GUARD).toContain('NUNCA mande uma lista ou formulário');
        expect(ORDER_CLOSING_GUARD).toContain('Se o sistema avisar que NÃO entregamos no CEP dela, não faça o resumo');
    });

    it('resumo segue um modelo com quantidade e CEP, sem repetir dados antes', () => {
        expect(ORDER_CLOSING_GUARD).toContain('📋 *Resumo do pedido*');
        expect(ORDER_CLOSING_GUARD).toContain('• Quantidade:');
        expect(ORDER_CLOSING_GUARD).toContain('— CEP [CEP]');
        expect(ORDER_CLOSING_GUARD).toContain('sem repetir os dados antes dele');
        expect(ORDER_CLOSING_GUARD).toContain('NÃO pergunte a rua: confirme a rua do CEP');
    });

    it('nunca fala de ficha/manual/sistema para a cliente e atende com calor (teste de 06/12)', () => {
        expect(CONDUCT_GUARD).toContain('NUNCA escreva essas palavras para ela');
        expect(HUMAN_SALES_GUARD).toContain('Calor humano');
        expect(HUMAN_SALES_GUARD).toContain('esse detalhe você não tem aqui agora');
        expect(HUMAN_SALES_GUARD).not.toContain('confirmar com a equipe');
    });

    it('não nega promoção que existe na ficha', () => {
        expect(HUMAN_SALES_GUARD).toContain('Nunca diga que não existe promoção se a ficha tiver uma');
    });

    it('campo vazio na ficha não manda "confirmar com a equipe"', () => {
        const sheet = formatProductSheet({
            id: 'p', user_id: 'u', campaign_id: 'c', name: 'Produto', sku: null, status: 'teste', description: null, benefits: null,
            regular_price: 100, promo_price: null, offers: null, cost: null, logzz_product_code: null, payment_terms: 'Na entrega',
            delivery_regions: null, delivery_time: null, warranty: null, policies: null, availability: null, faqs: null,
            objections: null, approved_arguments: null, approved_proofs: null, use_in_ai: true,
        } as Product);
        expect(sheet).toContain('Prazo de entrega: NÃO INFORMADO');
        expect(sheet).not.toContain('confirmar com a equipe');
    });
});
