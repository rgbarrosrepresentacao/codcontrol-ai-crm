import { describe, it, expect } from 'vitest';
import { followupProductInfo } from './product-info';
import type { Product } from '@/services/whatsapp/product-sheet';

const body = {
    name: 'Body Modelador DivaSlim', use_in_ai: true, status: 'teste',
    regular_price: '139.99', promo_price: '119.99', promo_rule: 'negociacao', promo_starts_at: null, promo_ends_at: null,
    offers: [{ label: 'Kit com 2 bodies', price: 179.99 }],
    delivery_time: '1 a 2 dias na maioria das cidades atendidas', sale_mode: 'entrega',
} as unknown as Product;

describe('o que o lembrete sabe do produto', () => {
    it('body: preço, kit com valor de cada peça, prazo e a condição especial só para quem achou caro', () => {
        const t = followupProductInfo(body).replace(/\s/g, " ");
        expect(t).toContain('Preço de 1 unidade: R$ 139,99');
        expect(t).toContain('Kit com 2 bodies — total R$ 179,99 (sai menos de R$ 90 cada');
        expect(t).toContain('Prazo de entrega: 1 a 2 dias');
        expect(t).toContain('só quando receber');
        expect(t).toContain('Condição especial: R$ 119,99');
        expect(t).toContain('SOMENTE se a cliente parou de responder depois de achar caro');
    });

    it('sem preço especial: avisa que não existe desconto', () => {
        const t = followupProductInfo({ ...body, promo_price: null, offers: [{ label: 'Kit com 3 frascos', price: 140 }] } as unknown as Product);
        const n = t.replace(/\s/g, " ");
        expect(t).toContain('Desconto: não existe');
        expect(n).toContain('(sai menos de R$ 47 cada');
        expect(t).not.toContain('Condição especial');
    });

    it('ficha desligada ou sem produto: nada', () => {
        expect(followupProductInfo(null)).toBe('');
        expect(followupProductInfo({ ...body, use_in_ai: false } as unknown as Product)).toBe('');
    });
});
