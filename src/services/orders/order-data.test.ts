import { describe, it, expect } from 'vitest';
import {
    normalizeOrderData, missingOrderFields, isOrderReady, isOrderSummary,
    detectPromo, formatSaleNotification, formatAddress,
} from './order-data';

const completo = {
    nome: 'Maria Teste', cpf: '', cep: '01310100', rua: 'Av. Paulista', numero: '1000',
    complemento: 'ap 12', bairro: 'Bela Vista', cidade: 'São Paulo', estado: 'sp',
    ponto_referencia: 'perto do metrô', produto: 'Body Modelador DivaSlim', variacao: 'M',
    quantidade: '1', valor_total: 'R$ 99,99', usou_promocao: false,
    preferencia_entrega: null, observacoes: 'null', cliente_confirmou: true,
};

describe('pedido: normalização', () => {
    it('limpa campos vazios, formata CEP e lê o valor em reais', () => {
        const o = normalizeOrderData(completo)!;
        expect(o.cep).toBe('01310-100');
        expect(o.estado).toBe('SP');
        expect(o.cpf).toBeNull();
        expect(o.observacoes).toBeNull();
        expect(o.valor_total).toBe(99.99);
        expect(o.quantidade).toBe(1);
    });
    it('aceita resposta inválida sem quebrar', () => {
        expect(normalizeOrderData(null)).toBeNull();
        expect(normalizeOrderData('texto')).toBeNull();
        expect(normalizeOrderData({ quantidade: 'abc', valor_total: 0 })!.quantidade).toBe(1);
    });
});

describe('pedido: só vira venda com dados completos e confirmação', () => {
    it('completo e confirmado → pronto', () => {
        const o = normalizeOrderData(completo)!;
        expect(missingOrderFields(o)).toEqual([]);
        expect(isOrderReady(o)).toBe(true);
    });
    it('sem número da casa → lista o que falta', () => {
        const o = normalizeOrderData({ ...completo, numero: '' })!;
        expect(missingOrderFields(o)).toEqual(['número da casa']);
        expect(isOrderReady(o)).toBe(false);
    });
    it('CEP incompleto é recusado', () => {
        const o = normalizeOrderData({ ...completo, cep: '0131' })!;
        expect(missingOrderFields(o)).toContain('CEP válido (8 números)');
    });
    it('dados completos mas cliente não confirmou → não é venda ainda', () => {
        expect(isOrderReady(normalizeOrderData({ ...completo, cliente_confirmou: false }))).toBe(false);
    });
    it('reconhece o resumo da IA', () => {
        expect(isOrderSummary('📋 *Resumo do pedido*\nProduto: ...')).toBe(true);
        expect(isOrderSummary('Oi, tudo bem?')).toBe(false);
    });
});

describe('pedido: promoção e aviso ao dono', () => {
    it('detecta promoção pelo valor da ficha', () => {
        const o = normalizeOrderData(completo)!;
        expect(detectPromo(o, 99.99, 139.99)).toBe(true);
        expect(detectPromo({ ...o, valor_total: 139.99 }, 99.99, 139.99)).toBe(false);
        expect(detectPromo({ ...o, valor_total: 199.98, quantidade: 2 }, 99.99, 139.99)).toBe(true);
    });
    it('aviso mostra valor, promoção, tamanho, endereço e referência', () => {
        const o = normalizeOrderData(completo)!;
        const msg = formatSaleNotification(o, '5511999999999', true, 'https://exemplo/dashboard/pedidos');
        expect(msg).toContain('NOVA VENDA CONFIRMADA');
        expect(msg).toMatch(/Valor combinado:\* R\$\s?99,99 \(com promoção\)/);
        expect(msg).toContain('Body Modelador DivaSlim — M');
        expect(msg).toContain('perto do metrô');
        expect(msg).not.toContain('CPF');
        expect(msg).toContain('https://exemplo/dashboard/pedidos');
    });
    it('sem valor identificado, avisa para conferir', () => {
        const o = normalizeOrderData({ ...completo, valor_total: null })!;
        expect(formatSaleNotification(o, '55', false, null)).toContain('não identificado, confira a conversa');
    });
    it('monta o endereço numa linha', () => {
        const o = normalizeOrderData(completo)!;
        expect(formatAddress(o)).toBe('Av. Paulista, 1000 (ap 12) — Bela Vista — São Paulo/SP — CEP 01310-100');
    });
});

describe('pedido: regra da IA e marcador combinam', () => {
    it('a instrução da IA usa o mesmo marcador que o sistema procura', async () => {
        const { ORDER_CLOSING_GUARD } = await import('@/lib/constants');
        expect(isOrderSummary(ORDER_CLOSING_GUARD)).toBe(true);
    });
});

describe('pedido: tamanho e cor obrigatórios quando a ficha tem', () => {
    const vars = { sizes: ['P', 'M', 'G'], colors: ['Preto', 'Nude'] };
    it('sem tamanho escolhido não vira venda', () => {
        const o = normalizeOrderData({ ...completo, variacao: 'Preto' })!;
        expect(missingOrderFields(o, vars)).toEqual(['tamanho (P, M, G)']);
        expect(isOrderReady(o, vars)).toBe(false);
    });
    it('tamanho que não existe na ficha não vale', () => {
        const o = normalizeOrderData({ ...completo, variacao: 'XG, Preto' })!;
        expect(missingOrderFields(o, vars)).toEqual(['tamanho (P, M, G)']);
    });
    it('tamanho e cor certos → pronto', () => {
        const o = normalizeOrderData({ ...completo, variacao: 'M, Nude' })!;
        expect(isOrderReady(o, vars)).toBe(true);
    });
    it('produto sem variação não exige nada', () => {
        const o = normalizeOrderData({ ...completo, variacao: null })!;
        expect(isOrderReady(o)).toBe(true);
    });
});
