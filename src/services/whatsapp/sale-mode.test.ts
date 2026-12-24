import { describe, it, expect } from 'vitest';
import { resolveSaleMode, scriptAsksCep } from './sale-mode';
import { formatProductSheet, saleModeOf, type Product } from './product-sheet';
import { salesStageHint } from './sales-flow';
import {
    CONDUCT_GUARD, HUMAN_SALES_GUARD, ORDER_CLOSING_GUARD, LINK_CLOSING_GUARD, QUOTE_CLOSING_GUARD,
    OWN_WAY_CLOSING_GUARD, closingGuardFor, conductGuardFor, humanSalesGuardFor,
} from '@/lib/constants';
import {
    buyerContext, formatChangeRequestAlert, formatSaleNotification, missingOrderFields, orderGateContext,
    summaryPayment, confirmationState, isFullSummary, ORDER_SUMMARY_MARKER, type OrderData,
} from '@/services/orders/order-data';
import { recentOrderContext, type RecentOrder } from '@/services/delivery/delivery-chat';
import { followupProductInfo, ownWayNote } from '@/services/follow-up/product-info';
import { buildCepContext } from '@/services/logistics/coverage';

const creme = {
    name: 'Creme Exemplo 240g', sku: null, status: 'teste', description: 'Creme hidratante.', benefits: null,
    regular_price: 129, promo_price: null, offers: [], payment_terms: 'Paga depois que receber, por Pix ou boleto.',
    delivery_regions: null, delivery_cities: 'São Paulo - SP', delivery_time: null, warranty: null, policies: null,
    availability: null, faqs: [], objections: [], use_in_ai: true, sale_mode: 'livre',
    quote_questions: 'nome, endereço com CEP e CPF',
} as unknown as Product;

const pedido: OrderData = {
    nome: 'Ana Souza', cpf: null, cep: null, rua: null, numero: null, complemento: null, bairro: null, cidade: null,
    estado: null, ponto_referencia: null, produto: 'Creme Exemplo 240g', variacao: null, quantidade: 1, valor_total: 129,
    usou_promocao: false, preferencia_entrega: null, observacoes: null, cliente_confirmou: true,
};

/** Palavras de quem paga na entrega: nada disso pode aparecer por conta própria em "Do meu jeito". */
const COD = /paga (?:quando|só quando) receber|ao entregador|Logzz|transportadora/i;

describe('qual jeito de vender vale na conversa', () => {
    const semFicha = { productId: null, saleMode: 'entrega' as const };

    it('a ficha do produto da campanha manda', () => {
        expect(resolveSaleMode({ productId: 'p1', saleMode: 'entrega' }, 'livre')).toBe('entrega');
        expect(resolveSaleMode({ productId: 'p1', saleMode: 'livre' }, 'entrega')).toBe('livre');
    });

    it('sem ficha, vale a resposta da conta', () => {
        for (const mode of ['entrega', 'link', 'orcamento', 'livre'] as const) {
            expect(resolveSaleMode(semFicha, mode)).toBe(mode);
        }
    });

    it('sem resposta (ou valor desconhecido), continua paga na entrega', () => {
        for (const v of [null, undefined, '', 'outro']) expect(resolveSaleMode(semFicha, v)).toBe('entrega');
    });

    it('a ficha reconhece o modo novo', () => {
        expect(saleModeOf(creme)).toBe('livre');
    });

    it('só ajuda com CEP quando o dono cita CEP', () => {
        expect(scriptAsksCep('pedir nome e endereço com CEP', '')).toBe(true);
        expect(scriptAsksCep(null, 'Nunca pedir o cep antes da hora.')).toBe(true);
        expect(scriptAsksCep('pedir só o nome', 'conceito de atendimento')).toBe(false);
        expect(scriptAsksCep(undefined, null)).toBe(false);
    });
});

describe('regras da IA em "Do meu jeito"', () => {
    it('roteiro próprio, com o título que registra o pedido', () => {
        expect(closingGuardFor('livre')).toBe(OWN_WAY_CLOSING_GUARD);
        expect(OWN_WAY_CLOSING_GUARD).toContain(ORDER_SUMMARY_MARKER);
        expect(OWN_WAY_CLOSING_GUARD).toContain('peça SOMENTE os que o dono pede');
        expect(OWN_WAY_CLOSING_GUARD).not.toContain('• Pagamento: na entrega');
    });

    it('não manda pedir CEP primeiro nem falar de paga na entrega', () => {
        const jeito = humanSalesGuardFor('livre');
        expect(jeito).not.toMatch(/CEP/);
        expect(jeito).not.toMatch(/pagamento na entrega/i);
        expect(jeito).toContain('do jeito que o dono explicou');
        const conduta = conductGuardFor('livre');
        expect(conduta).toContain('nas instruções do dono, na FICHA OFICIAL DO PRODUTO');
        expect(conduta).not.toContain('PAGAMENTO NA ENTREGA');
        expect(salesStageHint({ rows: [{ from_me: true, content: 'Fica R$ 129,00' }] as never, hasCep: false, saleMode: 'livre', isBuyer: false })).toBeNull();
    });

    it('os outros modos continuam exatamente como antes', () => {
        for (const mode of ['entrega', 'link', 'orcamento', undefined] as const) expect(conductGuardFor(mode)).toBe(CONDUCT_GUARD);
        expect(humanSalesGuardFor('entrega')).toBe(HUMAN_SALES_GUARD);
        expect(humanSalesGuardFor('link')).toBe(HUMAN_SALES_GUARD);
        expect(closingGuardFor('entrega')).toBe(ORDER_CLOSING_GUARD);
        expect(closingGuardFor(undefined)).toBe(ORDER_CLOSING_GUARD);
        expect(closingGuardFor('link')).toBe(LINK_CLOSING_GUARD);
        expect(closingGuardFor('orcamento')).toBe(QUOTE_CLOSING_GUARD);
    });
});

describe('ficha e lembrete em "Do meu jeito"', () => {
    it('a ficha diz o que pedir e não impõe entrega da Logzz', () => {
        const sheet = formatProductSheet(creme);
        expect(sheet).toContain('O QUE PEDIR PARA FECHAR O PEDIDO (peça só isto): nome, endereço com CEP e CPF');
        expect(sheet).toContain('Forma de pagamento: Paga depois que receber');
        expect(sheet).not.toMatch(/NÃO INFORMADO/);
        expect(sheet).not.toMatch(/SÓ EM ALGUMAS CIDADES/);
        expect(sheet).not.toMatch(COD);
    });

    it('o lembrete não inventa "paga ao entregador"', () => {
        const info = followupProductInfo(creme);
        expect(info).toContain('como o dono escreveu: Paga depois que receber, por Pix ou boleto)');
        expect(info).toContain('não peça CEP no lembrete');
        expect(info).not.toContain('só quando receber');
        expect(ownWayNote()).toContain('Prompt Base do Atendente');
    });
});

describe('pedido em "Do meu jeito"', () => {
    it('o sistema só exige nome e produto (o resto quem pede é o dono)', () => {
        expect(missingOrderFields(pedido, {}, { ownWay: true })).toEqual([]);
        expect(missingOrderFields({ ...pedido, nome: null }, {}, { ownWay: true })).toEqual(['nome completo']);
        expect(missingOrderFields(pedido)).toContain('CEP');
    });

    it('só citar "resumo do pedido" não registra: precisa do resumo com os campos', () => {
        const frase = [
            { role: 'assistant', content: 'Só falta sua cidade para eu preparar o resumo do pedido.' },
            { role: 'user', content: 'Sim, pode confirmar' },
        ];
        expect(confirmationState(frase, { ownWay: true })).toBe('none');
        const resumo = [
            { role: 'assistant', content: '📋 *Resumo do pedido*\n• Produto: Creme\n• Nome: Ana\n\nPosso confirmar seu pedido?' },
            { role: 'user', content: 'Sim, pode confirmar' },
        ];
        expect(confirmationState(resumo, { ownWay: true })).toBe('confirmed');
        expect(isFullSummary('📋 *Resumo do pedido*\n*Produto:* Creme')).toBe(true);
        expect(isFullSummary('Já te mando o resumo do pedido')).toBe(false);
    });

    it('o aviso do CEP não fala em entregador', () => {
        const lookup = { status: 'ok' as const, address: { cep: '13010-100', street: 'Rua das Flores', neighborhood: 'Centro', city: 'Campinas', uf: 'SP' } };
        expect(buildCepContext(lookup, null, undefined, { ownWay: true })).not.toMatch(/entregador/);
        expect(buildCepContext(lookup, null, undefined, { ownWay: true })).toContain('NÃO peça para ela confirmar o CEP');
        expect(buildCepContext(lookup, null)).toContain('o entregador se guia por ele');
    });

    it('tamanho e cor continuam obrigatórios quando o produto tem', () => {
        expect(missingOrderFields(pedido, { sizes: ['P', 'M'] }, { ownWay: true })).toEqual(['tamanho (P, M)']);
    });

    it('avisos para a IA não falam de pagar quando receber por conta própria', () => {
        const gate = { status: 'created' as const, order: pedido };
        expect(orderGateContext('confirmed', gate, { ownWay: true })).toContain('[PEDIDO REGISTRADO]');
        expect(orderGateContext('confirmed', gate, { ownWay: true })).not.toMatch(COD);
        expect(orderGateContext('confirmed', { status: 'error', reason: 'x' }, { ownWay: true })).not.toMatch(COD);
        expect(buyerContext([], false, { ownWay: true })).not.toMatch(COD);
        expect(orderGateContext('confirmed', gate)).toContain('ela paga quando receber');
    });

    it('o aviso de venda usa o pagamento do resumo e não fala de Logzz', () => {
        const resumo = '📋 *Resumo do pedido*\n• Produto: Creme\n• Nome: Ana Souza\n• Pagamento: depois de receber, por Pix ou boleto\n\nPosso confirmar?';
        expect(summaryPayment(resumo)).toBe('depois de receber, por Pix ou boleto');
        expect(summaryPayment('sem resumo')).toBeNull();
        const aviso = formatSaleNotification(pedido, '5511999990000', false, null, { ownWay: true, payment: summaryPayment(resumo) });
        expect(aviso).toContain('*Pagamento:* depois de receber, por Pix ou boleto');
        expect(aviso).toContain('marque como "Enviado"');
        expect(aviso).not.toMatch(/Logzz|na entrega|Endereço/);
        expect(formatSaleNotification(pedido, '5511999990000', false, null)).toContain('*Pagamento:* na entrega');
        expect(formatChangeRequestAlert('5511999990000', 'Ana', 'muda a cor', null, { ownWay: true })).toContain('antes de enviar');
    });

    it('pedido já anotado: sem transportadora nem agendamento', () => {
        const base = { id: 'o1', product_name: 'Creme', variation: null, quantity: 1, total_price: 129, delivery_date: null, logzz_status: null, created_at: '2026-12-20T12:00:00Z', sale_type: 'livre' };
        for (const status of ['lancar', 'lancado', 'frustrado']) {
            const text = recentOrderContext({ ...base, status } as RecentOrder);
            expect(text, status).not.toMatch(/transportadora|agendad|entregador/i);
            expect(text, status).toContain('[CHAMAR_PESSOA');
        }
        expect(recentOrderContext({ ...base, status: 'lancado' } as RecentOrder)).toContain('já ENVIADO');
        expect(recentOrderContext({ ...base, sale_type: 'entrega', status: 'lancar' } as RecentOrder)).toContain('transportadora');
    });
});
