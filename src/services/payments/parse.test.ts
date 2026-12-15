import { describe, expect, it } from 'vitest';
import { detectPlatform, genericKind, nextOrderStatus, normalizePhone, parsePaymentWebhook, parseRawBody, redactPayload } from './parse';

// Exemplos baseados nos manuais oficiais (valores de exemplo, nenhum dado real).

const kiwify = {
    order_id: 'k-1', order_ref: 'AbC123', order_status: 'paid', webhook_event_type: 'order_approved', payment_method: 'pix',
    Product: { product_id: 'p-9', product_name: 'Curso de Bolo' },
    Customer: { full_name: 'Maria Souza', email: 'Maria@Exemplo.com', mobile: '+5511987654321', CPF: '12345678900' },
    Commissions: { charge_amount: 9700, kiwify_fee: 891, currency: 'BRL' },
};

const hotmart = {
    id: 'e-1', event: 'PURCHASE_APPROVED', version: '2.0.0',
    data: {
        product: { id: 213344, ucode: 'u-1', name: 'Product Name' },
        buyer: { email: 'buyer@email.com', name: 'Buyer Name', checkout_phone: '999999999', checkout_phone_code: '31', document: '123' },
        commissions: [{ value: 0.65, currency_value: 'BRL', source: 'MARKETPLACE' }, { value: 3.1, currency_value: 'USD', source: 'PRODUCER' }],
        purchase: { price: { value: 150.6, currency_value: 'BRL' }, full_price: { value: 134 }, transaction: 'HP02316330308193', status: 'APPROVED', payment: { type: 'PIX' } },
    },
};

const cakto = {
    secret: 'segredo', event: 'purchase_approved',
    data: {
        id: 'b3df', refId: '4852F91', status: 'paid', amount: 5.0, fees: 0.99, paymentMethod: 'credit_card',
        customer: { name: 'John Doe', email: 'john.doe@example.com', phone: '5534999999999' },
        product: { id: 'cd28', name: 'Produto Teste' },
    },
};

const eduzz = {
    id: 'z1', event: 'myeduzz.invoice_paid',
    data: {
        id: '12345678', status: 'paid',
        buyer: { name: 'Alice Johnson', email: 'alice.johnson@example.com', phone: '555-789-1234', cellphone: '(11) 98888-7777' },
        items: [{ productId: 'B1', name: 'Bump', isBump: true }, { productId: 'P567', name: 'Widget X', isBump: false }],
        price: { currency: 'BRL', value: 301.5 }, paid: { value: 301.5 }, paymentMethod: 'creditCard', transaction: { id: '123456' },
    },
};

const ticto = {
    version: '2.0', commission_type: 'producer', status: 'authorized', token: 'tk', payment_method: 'credit_card',
    order: { id: 710, hash: 'TOCE0E1122005PDB10HZ', paid_amount: 10000 },
    item: { product_name: 'PRODUTO TICTO', product_id: 268, amount: 10000 },
    customer: { name: 'Leonardo', email: 'leonardo@ticto.com.br', phone: { ddi: '55', ddd: '11', number: '999998888' } },
    marketplace_commission: 699,
};

describe('parsePaymentWebhook', () => {
    it('Kiwify: venda aprovada, valor em centavos, taxa e telefone', () => {
        const [e] = parsePaymentWebhook(kiwify);
        expect(e).toMatchObject({
            platform: 'kiwify', kind: 'pago', ref: 'k-1', name: 'Maria Souza', email: 'maria@exemplo.com',
            phone: '5511987654321', product: 'Curso de Bolo', amount: 97, fee: 8.91, method: 'pix',
        });
    });

    it('Kiwify: Pix gerado e reembolso', () => {
        expect(parsePaymentWebhook({ ...kiwify, webhook_event_type: 'pix_created', order_status: 'waiting_payment' })[0].kind).toBe('aguardando');
        expect(parsePaymentWebhook({ ...kiwify, webhook_event_type: 'order_refunded', order_status: 'refunded' })[0].kind).toBe('cancelado');
        expect(parsePaymentWebhook({ ...kiwify, webhook_event_type: 'chargeback', order_status: 'chargedback' })[0].kind).toBe('cancelado');
        expect(parsePaymentWebhook({ ...kiwify, webhook_event_type: 'order_rejected', order_status: 'refused' })[0].kind).toBe('recusado');
    });

    it('Hotmart: junta DDD e número, usa o preço da oferta e a taxa da Hotmart em reais', () => {
        const [e] = parsePaymentWebhook(hotmart, { 'x-hotmart-hottok': 'x' });
        expect(e).toMatchObject({ platform: 'hotmart', kind: 'pago', ref: 'HP02316330308193', phone: '5531999999999', amount: 150.6, fee: 0.65, product: 'Product Name' });
        expect(parsePaymentWebhook({ ...hotmart, event: 'PURCHASE_BILLET_PRINTED' })[0].kind).toBe('aguardando');
        expect(parsePaymentWebhook({ ...hotmart, event: 'PURCHASE_CHARGEBACK' })[0].kind).toBe('cancelado');
        expect(parsePaymentWebhook({ ...hotmart, event: 'PURCHASE_EXPIRED' })[0].kind).toBe('expirado');
    });

    it('Cakto: valor em reais; Webhook V2 com várias vendas juntas', () => {
        const [e] = parsePaymentWebhook(cakto);
        expect(e).toMatchObject({ platform: 'cakto', kind: 'pago', ref: 'b3df', phone: '5534999999999', amount: 5, fee: 0.99 });
        const many = parsePaymentWebhook({ ...cakto, event: 'pix_gerado', data: [cakto.data, { ...cakto.data, id: 'x2' }] });
        expect(many.map(m => [m.kind, m.ref])).toEqual([['aguardando', 'b3df'], ['aguardando', 'x2']]);
        expect(parsePaymentWebhook({ ...cakto, event: 'checkout_abandonment', data: { customerName: 'Ana', customerCellphone: '34999990000', product: { name: 'P' } } })[0])
            .toMatchObject({ kind: 'carrinho', name: 'Ana', phone: '5534999990000' });
    });

    it('Eduzz: celular, produto principal (não o bump) e valor pago', () => {
        const [e] = parsePaymentWebhook(eduzz);
        expect(e).toMatchObject({ platform: 'eduzz', kind: 'pago', ref: '12345678', phone: '5511988887777', product: 'Widget X', amount: 301.5 });
        expect(parsePaymentWebhook({ ...eduzz, event: 'myeduzz.invoice_opened' })[0].kind).toBe('aguardando');
    });

    it('Ticto: telefone em partes e valores em centavos', () => {
        const [e] = parsePaymentWebhook(ticto);
        expect(e).toMatchObject({ platform: 'ticto', kind: 'pago', ref: 'TOCE0E1122005PDB10HZ', phone: '5511999998888', amount: 100, fee: 6.99 });
        expect(parsePaymentWebhook({ ...ticto, status: 'pix_created' })[0].kind).toBe('aguardando');
        expect(parsePaymentWebhook({ ...ticto, status: 'refunded' })[0].kind).toBe('cancelado');
    });

    it('outra plataforma: procura os campos pelos nomes comuns', () => {
        const [e] = parsePaymentWebhook({ trans_status: 'Aprovada', buyer: { email: 'a@b.com', phone: '(98) 98877-6655' }, product_name: 'X', amount: '49,90', transaction: 'T1' });
        expect(e).toMatchObject({ platform: 'outra', kind: 'pago', email: 'a@b.com', phone: '5598988776655', ref: 'T1', amount: 49.9 });
    });
});

describe('detalhes', () => {
    it('reconhece cada plataforma', () => {
        expect(detectPlatform(kiwify)).toBe('kiwify');
        expect(detectPlatform(hotmart)).toBe('hotmart');
        expect(detectPlatform(cakto)).toBe('cakto');
        expect(detectPlatform(eduzz)).toBe('eduzz');
        expect(detectPlatform(ticto)).toBe('ticto');
        expect(detectPlatform({ foo: 1 })).toBe('outra');
    });

    it('telefone: sem 55 ganha o 55; curto demais é ignorado', () => {
        expect(normalizePhone('11 98765-4321')).toBe('5511987654321');
        expect(normalizePhone('+55 (11) 98765-4321')).toBe('5511987654321');
        expect(normalizePhone('123')).toBeNull();
    });

    it('situação genérica', () => {
        expect(genericKind('Reembolsada')).toBe('cancelado');
        expect(genericKind('boleto impresso')).toBe('aguardando');
        expect(genericKind('APPROVED')).toBe('pago');
        expect(genericKind('xyz')).toBe('outro');
    });

    it('esconde CPF, cartão e senhas antes de guardar', () => {
        const r = redactPayload({ ...kiwify, token: 'x', Customer: { ...kiwify.Customer } }) as Record<string, Record<string, unknown>>;
        expect(r.Customer.CPF).toBe('•••');
        expect((r as Record<string, unknown>).token).toBe('•••');
        expect(r.Customer.email).toBe('Maria@Exemplo.com');
    });

    it('lê formulário (algumas plataformas não mandam JSON)', () => {
        expect(parseRawBody('status=approved&email=a%40b.com', 'application/x-www-form-urlencoded')).toEqual({ status: 'approved', email: 'a@b.com' });
        expect(parseRawBody('{"a":1}', 'application/json')).toEqual({ a: 1 });
    });

    it('situação do pedido: pago não volta atrás; reembolso cancela; Pix vencido cancela só o que não foi pago', () => {
        expect(nextOrderStatus(null, 'aguardando')).toBe('aguardando_pagamento');
        expect(nextOrderStatus('aguardando_pagamento', 'pago')).toBe('pago');
        expect(nextOrderStatus('pago', 'aguardando')).toBeNull();
        expect(nextOrderStatus('pago', 'pago')).toBeNull();
        expect(nextOrderStatus('pago', 'cancelado')).toBe('cancelado');
        expect(nextOrderStatus('cancelado', 'pago')).toBeNull();
        expect(nextOrderStatus('aguardando_pagamento', 'expirado')).toBe('cancelado');
        expect(nextOrderStatus('pago', 'expirado')).toBeNull();
        expect(nextOrderStatus(null, 'carrinho')).toBeNull();
    });
});
