import { describe, it, expect } from 'vitest';
import { mapLogzzStatus, extractLogzzFields, phoneKey, phoneTail, shouldApply, pickOrder, parseBody, secondaryOf, attentionNote, parseDeliveryDate, toIsoDay, type OrderLite } from './webhook-parse';

describe('situação da Logzz', () => {
    it('entende as palavras mais comuns', () => {
        expect(mapLogzzStatus('Entregue')).toBe('entregue');
        expect(mapLogzzStatus('PEDIDO ENTREGUE')).toBe('entregue');
        expect(mapLogzzStatus('delivered')).toBe('entregue');
        expect(mapLogzzStatus('Frustrado')).toBe('frustrado');
        expect(mapLogzzStatus('Não entregue')).toBe('frustrado');
        expect(mapLogzzStatus('nao_entregue')).toBe('frustrado');
        expect(mapLogzzStatus('Devolvido ao remetente')).toBe('frustrado');
        expect(mapLogzzStatus('Cancelado')).toBe('cancelado');
        expect(mapLogzzStatus('Reembolsado')).toBe('cancelado');
        expect(mapLogzzStatus('Agendado')).toBe('lancado');
        expect(mapLogzzStatus('Reagendado')).toBe('lancado');
        expect(mapLogzzStatus('Em rota de entrega')).toBe('lancado');
        expect(mapLogzzStatus('Saiu com o entregador')).toBe('lancado'); // "entregador" não é "entregue"
        expect(mapLogzzStatus('Em separação')).toBe('lancado');
    });

    it('lista oficial de status da Logzz (documentação do webhook de Pedidos, 08/12/2026)', () => {
        const expected: Record<string, string | null> = {
            'Agendado': 'lancado', 'Reagendado': 'lancado', 'Atrasado': 'lancado', 'Completo': 'entregue',
            'Frustrado': 'frustrado', 'Cancelado': 'cancelado', 'A enviar': 'lancado', 'Enviando': 'lancado',
            'Enviado': 'lancado', 'Reembolsado': 'cancelado', 'Confirmado': 'lancado', 'Em aberto': 'lancado',
            'A reagendar': 'lancado', 'Em separação': 'lancado', 'Em rota': 'lancado', 'A caminho': 'lancado',
            'Estoque insuficiente': null, 'Separado': 'lancado',
        };
        for (const [raw, status] of Object.entries(expected)) expect(mapLogzzStatus(raw), raw).toBe(status);
        expect(attentionNote('Estoque insuficiente')).toContain('estoque');
        expect(attentionNote('Agendado')).toBeNull();
    });

    it('nomes que aparecem na lista de status da Logzz', () => {
        expect(mapLogzzStatus('Agendado')).toBe('lancado');
        expect(mapLogzzStatus('Reagendado')).toBe('lancado');
        expect(mapLogzzStatus('Atrasado')).toBe('lancado');
        expect(mapLogzzStatus('Completo')).toBe('entregue'); // entregue e pago
        expect(mapLogzzStatus('Frustrado')).toBe('frustrado');
        expect(mapLogzzStatus('Cancelado')).toBe('cancelado');
        expect(mapLogzzStatus('Reembolsado')).toBe('cancelado');
        expect(mapLogzzStatus('Pedido incompleto')).toBeNull(); // não é "Completo"
    });

    it('situação desconhecida não muda nada', () => {
        expect(mapLogzzStatus('Pendente')).toBeNull();
        expect(mapLogzzStatus('3')).toBeNull();
        expect(mapLogzzStatus('')).toBeNull();
        expect(mapLogzzStatus(null)).toBeNull();
    });
});

describe('leitura do aviso', () => {
    it('acha situação, telefone da cliente e número do pedido em vários níveis', () => {
        const f = extractLogzzFields({
            event: 'order.updated',
            producer: { phone: '11 3333-4444 ramal' },
            order: { id: 'LZ-987', status: { id: 7, name: 'Entregue' } },
            client: { name: 'Maria', phone: '+55 (21) 99876-5432' },
        });
        expect(f.statusRaw).toBe('Entregue');
        expect(f.phone).toBe('+55 (21) 99876-5432');
        expect(f.logzzOrderId).toBe('LZ-987');
    });

    it('prefere a situação por extenso ao código numérico', () => {
        const f = extractLogzzFields({ status: 3, status_name: 'Frustrado', telefone: '21998765432', order_id: 55 });
        expect(f.statusRaw).toBe('Frustrado');
        expect(f.logzzOrderId).toBe('55');
    });

    it('formulário com colchetes e nomes em camelCase', () => {
        expect(extractLogzzFields(parseBody('status=Agendado&client%5Bphone%5D=11999998888&orderId=ABC'))).toEqual({
            statusRaw: 'Agendado', phone: '11999998888', logzzOrderId: 'ABC',
        });
        expect(extractLogzzFields({ statusName: 'Entregue', customerPhone: '11999998888' }).statusRaw).toBe('Entregue');
    });

    it('formato real da Logzz (aviso de teste do tipo Pedidos, 08/12/2026)', () => {
        // Mesmos campos do aviso de teste da Logzz; dados de mentira.
        const f = extractLogzzFields({
            order_number: '1000S0123P1000',
            order_status: 'Agendado',
            order_status_description: 'Your order is being processed.',
            client_name: 'John Doe',
            client_phone: '(21) 99876-5432',
            producer_phone: '(11) 98765-4321',
            affiliate_phone: '11-1234-5678',
            main_order_number: null,
            first_order: true,
            second_order: false,
            external_id: 'venq000x10',
            date_delivery: '2026-12-13 23:00:45',
            delivery_estimate: '23:00',
            logistic_fees: { total: '24,98', delivery_fee: '19,99', handling_fee: '4,99' },
            products: { main: { quantity: '3', product_code: 'FP12345', product_name: 'Produto', variations: [{ product_code: 'FP123451' }] } },
            utm: { utm_source: 'google', utm_campaign: 'summer-sale' },
        });
        // Telefone da cliente (não o do produtor nem do afiliado) e número do pedido.
        expect(f).toEqual({ statusRaw: 'Agendado', phone: '(21) 99876-5432', logzzOrderId: '1000S0123P1000' });
        expect(mapLogzzStatus(f.statusRaw)).toBe('lancado');
    });

    it('aviso estranho não quebra', () => {
        expect(extractLogzzFields(parseBody('qualquer coisa'))).toEqual({ statusRaw: null, phone: null, logzzOrderId: null });
        expect(extractLogzzFields(null)).toEqual({ statusRaw: null, phone: null, logzzOrderId: null });
        expect(parseBody('')).toEqual({});
    });
});

describe('pedido secundário', () => {
    it('reconhece pelo número do principal ou pela marca de secundário', () => {
        expect(secondaryOf({ second_order: true, main_order_number: 'M-1' })).toBe('M-1');
        expect(secondaryOf({ second_order: true, main_order_number: null })).toBe('?');
        expect(secondaryOf({ second_order: 'true' })).toBe('?');
        expect(secondaryOf({ second_order: false, main_order_number: null })).toBeNull();
        expect(secondaryOf(null)).toBeNull();
    });
});

describe('telefone', () => {
    it('compara com e sem 55, com e sem o 9', () => {
        expect(phoneKey('+55 (11) 99999-8888')).toBe('1199998888');
        expect(phoneKey('11999998888')).toBe('1199998888');
        expect(phoneKey('551199998888')).toBe('1199998888');
        expect(phoneKey('011999998888')).toBe('1199998888');
        expect(phoneKey('99998888')).toBeNull();
        expect(phoneTail('5521998765432')).toBe('(21) ****-5432');
    });
});

describe('troca de situação', () => {
    it('aviso atrasado não desfaz entrega; frustrado reagendado volta a lançado', () => {
        expect(shouldApply('lancar', 'lancado')).toBe(true);
        expect(shouldApply('lancado', 'entregue')).toBe(true);
        expect(shouldApply('entregue', 'lancado')).toBe(false);
        expect(shouldApply('frustrado', 'lancado', 'Reagendado')).toBe(true);
        expect(shouldApply('frustrado', 'lancado', 'Atrasado')).toBe(false); // atraso não desfaz frustrado
        expect(shouldApply('frustrado', 'lancado', 'A reagendar')).toBe(false); // ainda sem data nova
        expect(shouldApply('frustrado', 'lancado', 'Agendado')).toBe(true);
        expect(shouldApply('lancar', 'lancado', 'Em aberto')).toBe(true); // o dono lançou na Logzz
        expect(shouldApply('lancar', 'lancado', 'Atrasado')).toBe(true);
        expect(shouldApply('frustrado', 'entregue', 'Completo')).toBe(true); // entregue na nova tentativa
        expect(shouldApply('lancado', 'lancado')).toBe(false);
        expect(shouldApply('lancado', null)).toBe(false);
        expect(shouldApply('entregue', 'frustrado')).toBe(true);
    });
});

describe('qual pedido', () => {
    const o = (id: string, status: string, phone: string, created: string, logzz: string | null = null): OrderLite =>
        ({ id, status, customer_phone: phone, created_at: created, logzz_order_id: logzz });

    it('pelo número da Logzz primeiro; senão pelo telefone, em andamento e mais novo', () => {
        const orders = [
            o('velho', 'entregue', '5511999998888', '2026-11-01T00:00:00Z'),
            o('novo', 'lancado', '5511999998888', '2026-12-01T00:00:00Z'),
            o('outra', 'lancado', '5521988887777', '2026-12-02T00:00:00Z', 'LZ-1'),
        ];
        expect(pickOrder(orders, { logzzOrderId: 'LZ-1', phone: null })?.id).toBe('outra');
        expect(pickOrder(orders, { logzzOrderId: null, phone: '(11) 99999-8888' })?.id).toBe('novo');
        expect(pickOrder(orders, { logzzOrderId: null, phone: '31911112222' })).toBeNull();
    });

    it('não pega pedido já ligado a outro pedido da Logzz', () => {
        const orders = [o('a', 'lancado', '11999998888', '2026-12-01T00:00:00Z', 'LZ-A')];
        expect(pickOrder(orders, { logzzOrderId: 'LZ-B', phone: '11999998888' })).toBeNull();
    });
});

describe('data da entrega no aviso da Logzz', () => {
    it('lê o date_delivery (horário de Brasília)', () => {
        expect(parseDeliveryDate({ date_delivery: '2026-12-13 23:00:45', date_delivery_day: null, delivery_estimate: '23:00' })).toBe('2026-12-13');
        expect(parseDeliveryDate({ date_delivery: null, date_delivery_day: '13/12/2026' })).toBe('2026-12-13');
    });

    it('data vazia ou impossível não vale', () => {
        // Formato real da Logzz em 15/12/2026.
        expect(parseDeliveryDate({ date_delivery: '16.12.2026', date_delivery_day: 'quarta-feira' })).toBe('2026-12-16');
        expect(parseDeliveryDate({ date_delivery: '16-12-2026' })).toBe('2026-12-16');
        expect(parseDeliveryDate({ date_delivery: '31.02.2026' })).toBeNull();
        expect(parseDeliveryDate({ date_delivery: '0000-00-00 00:00:00' })).toBeNull();
        expect(parseDeliveryDate({})).toBeNull();
        expect(parseDeliveryDate('texto')).toBeNull();
        expect(toIsoDay('2026-02-30')).toBeNull();
    });
});
