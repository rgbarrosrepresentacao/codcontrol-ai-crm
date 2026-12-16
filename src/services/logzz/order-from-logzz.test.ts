import { describe, it, expect } from 'vitest';
import { brMoney, extractLogzzOrderInfo } from './webhook-parse';

describe('brMoney', () => {
    it('lê valores no formato brasileiro e com ponto', () => {
        expect(brMoney('179,99')).toBe(179.99);
        expect(brMoney('1.234,50')).toBe(1234.5);
        expect(brMoney('179.99')).toBe(179.99);
        expect(brMoney(90)).toBe(90);
        expect(brMoney('R$ 25,00')).toBe(25);
    });
    it('vazio ou inválido vira null', () => {
        expect(brMoney('')).toBeNull();
        expect(brMoney(null)).toBeNull();
        expect(brMoney('abc')).toBeNull();
        expect(brMoney(-5)).toBeNull();
    });
});

describe('extractLogzzOrderInfo', () => {
    it('monta produto, variações, quantidade e valor do aviso da Logzz', () => {
        const info = extractLogzzOrderInfo({
            client_name: 'Maria Teste',
            order_quantity: '2',
            order_final_price: '179,99',
            products: { main: {
                product_name: 'Macaquinho Modelador DivaSlim', quantity: '2', sale_price: '179,99',
                variations: [
                    { quantity: 1, product_name: 'Macaquinho Modelador DivaSlim-G-Preto' },
                    { quantity: 1, product_name: 'Macaquinho Modelador DivaSlim-G-Bege' },
                ],
            } },
        });
        expect(info).toEqual({
            customerName: 'Maria Teste',
            productName: 'Macaquinho Modelador DivaSlim',
            variation: 'G-Preto, G-Bege',
            quantity: 2,
            totalPrice: 179.99,
        });
    });
    it('mostra a quantidade de cada variação quando passa de 1', () => {
        const info = extractLogzzOrderInfo({ products: { main: { product_name: 'Body', variations: [{ quantity: '2', product_name: 'Body - P' }] } } });
        expect(info.variation).toBe('2x P');
        expect(info.quantity).toBe(1);
        expect(info.totalPrice).toBeNull();
    });
    it('aviso sem produto não quebra', () => {
        expect(extractLogzzOrderInfo({})).toEqual({ customerName: null, productName: null, variation: null, quantity: 1, totalPrice: null });
        expect(extractLogzzOrderInfo(null)).toEqual({ customerName: null, productName: null, variation: null, quantity: 1, totalPrice: null });
    });
});
