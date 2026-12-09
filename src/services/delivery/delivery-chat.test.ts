import { describe, it, expect, vi, beforeEach } from 'vitest';

const ownerMock = vi.hoisted(() => vi.fn(async () => true));
vi.mock('@/services/whatsapp/notifications', () => ({ NotificationService: { sendSaleNotification: ownerMock } }));
const pushMock = vi.hoisted(() => vi.fn(async () => 0));
vi.mock('@/services/push/push', () => ({ notifyUser: pushMock }));

import {
    afterDeliveryReply, claimsHandoff, deliveryChatContext, deliveryRequests, findDeliveryOrder, splitClientTurns,
    takeDeliveryMarkers, type DeliveryOrder, type DeliveryTurn,
} from './delivery-chat';

type Op = [string, unknown[]];
interface Call { table: string; ops: Op[] }
const has = (c: Call, op: string) => c.ops.some(([o]) => o === op);
const arg = (c: Call, op: string) => c.ops.find(([o]) => o === op)![1][0];

/** Banco falso: grava cada consulta e responde o que o teste mandar. */
function fakeDb(respond: (call: Call) => unknown) {
    const calls: Call[] = [];
    const client = {
        from(table: string) {
            const call: Call = { table, ops: [] };
            calls.push(call);
            const builder: Record<string, unknown> = new Proxy({}, {
                get(_t, prop) {
                    if (prop === 'then') return (res: (v: unknown) => unknown) => Promise.resolve({ data: respond(call) ?? null, error: null }).then(res);
                    return (...args: unknown[]) => { call.ops.push([String(prop), args]); return builder; };
                },
            });
            return builder;
        },
    };
    return { calls, db: client as unknown as DeliveryTurn['db'] };
}

const ORDER: DeliveryOrder = {
    id: 'pedido-1', status: 'lancado', product_name: 'Body Modelador', variation: 'M — Preto', quantity: 1,
    total_price: 197, delivery_date: '2026-12-11', logzz_status: 'Agendado', created_at: '2026-12-08T15:00:00Z',
};

beforeEach(() => {
    ownerMock.mockClear();
    pushMock.mockClear();
});

describe('o que a Camila sabe do pedido na entrega', () => {
    it('produto, valor, dia e situação', () => {
        const c = deliveryChatContext(ORDER);
        expect(c).toContain('[PEDIDO NA ENTREGA]');
        expect(c).toContain('- Produto: Body Modelador — M — Preto');
        expect(c).toContain('- Valor: R$');
        expect(c).toContain('197,00, pago na entrega');
        expect(c).toContain('- Situação: entrega agendada (transportadora: Agendado)');
        expect(c).toContain('- Dia da entrega: sexta-feira, 11/12');
        expect(c).toContain('[AVISAR_DONO:');
        expect(c).toContain('[CHAMAR_PESSOA:');
        expect(c).toContain('venda normalmente');
    });

    it('entrega que não deu certo e dia ainda não informado', () => {
        const c = deliveryChatContext({ ...ORDER, status: 'frustrado', logzz_status: 'Frustrado', delivery_date: null });
        expect(c).toContain('a entrega não deu certo e precisa de um novo dia');
        expect(c).toContain('ainda não informado pela transportadora');
    });

    it('procura só pedido da cliente que já foi para a entrega, dos últimos 20 dias', async () => {
        const { calls, db } = fakeDb(() => ORDER);
        const found = await findDeliveryOrder(db, 'dono', 'contato-1', new Date('2026-12-10T13:00:00Z'));
        expect(found).toEqual(ORDER);
        const q = calls[0];
        expect(q.table).toBe('orders');
        expect(q.ops).toContainEqual(['eq', ['user_id', 'dono']]);
        expect(q.ops).toContainEqual(['eq', ['contact_id', 'contato-1']]);
        expect(q.ops).toContainEqual(['in', ['status', ['lancado', 'frustrado']]]);
        expect(q.ops).toContainEqual(['gte', ['created_at', '2026-11-20T13:00:00.000Z']]);
    });
});

describe('marcadores da Camila (a cliente nunca vê)', () => {
    it('tira o marcador e guarda o pedido', () => {
        expect(takeDeliveryMarkers('Anotei, Ana! A equipe vai remarcar e confirmar por aqui. 😊\n[AVISAR_DONO: remarcar para sábado]'))
            .toEqual({ text: 'Anotei, Ana! A equipe vai remarcar e confirmar por aqui. 😊', alert: 'remarcar para sábado', handoff: null });
        expect(takeDeliveryMarkers('Sinto muito! Vou chamar uma pessoa da equipe. [CHAMAR_PESSOA: quer cancelar]'))
            .toEqual({ text: 'Sinto muito! Vou chamar uma pessoa da equipe.', alert: null, handoff: 'quer cancelar' });
    });

    it('resposta sem marcador fica exatamente igual', () => {
        const reply = 'Oi, Ana!  \n\n\n\nSua entrega é sexta. ';
        expect(takeDeliveryMarkers(reply)).toEqual({ text: reply, alert: null, handoff: null });
    });

    it('resposta que era só o marcador vira uma frase pronta', () => {
        expect(takeDeliveryMarkers('[CHAMAR_PESSOA: reclamação]').text).toContain('Vou chamar uma pessoa da equipe');
        expect(takeDeliveryMarkers('[AVISAR_DONO: pagar no pix]').text).toContain('A equipe vai ajustar');
    });
});

describe('o que a cliente pediu', () => {
    it('entende os pedidos mais comuns', () => {
        expect(deliveryRequests('Quero cancelar meu pedido')).toEqual(['cancelar']);
        expect(deliveryRequests('Que absurdo, veio errado!')).toEqual(['reclamacao']);
        expect(deliveryRequests('Não vou estar em casa sexta')).toEqual(['remarcar']);
        expect(deliveryRequests('dá pra deixar pra outro dia?')).toEqual(['remarcar']);
        expect(deliveryRequests('quero mudar o endereço')).toEqual(['endereco']);
        expect(deliveryRequests('Posso pagar no PIX?')).toEqual(['pagamento']);
        expect(deliveryRequests('Amanhã não posso, aceita cartão?')).toEqual(['remarcar', 'pagamento']);
    });

    it('não confunde conversa normal com pedido', () => {
        expect(deliveryRequests('Sim, vai ter alguém')).toEqual([]);
        expect(deliveryRequests('Isso não é golpe né?')).toEqual([]);
        expect(deliveryRequests('Fiz o pedido outro dia, quando chega?')).toEqual([]);
        expect(deliveryRequests('Acredito que sim, obrigada')).toEqual([]);
        expect(deliveryRequests(null)).toEqual([]);
    });

    it('a resposta disse que vai chamar uma pessoa', () => {
        expect(claimsHandoff('Sinto muito, Ana! Vou chamar uma pessoa da equipe para cuidar disso.')).toBe(true);
        expect(claimsHandoff('Já vou acionar o responsável.')).toBe(true);
        expect(claimsHandoff('Anotei! A equipe vai remarcar e confirmar por aqui.')).toBe(false);
        expect(claimsHandoff('Vou passar para a equipe ajustar o endereço.')).toBe(false);
    });

    it('separa as mensagens desta rodada das de antes', () => {
        const rows = [
            { content: 'oi', from_me: false },
            { content: 'Olá!', from_me: true },
            { content: 'não vai ter ninguém', from_me: false },
            { content: 'sábado pode?', from_me: false },
            { content: 'Anotei!', from_me: true },
        ];
        expect(splitClientTurns(rows)).toEqual({ current: ['não vai ter ninguém', 'sábado pode?'], earlier: ['oi'] });
        expect(splitClientTurns([])).toEqual({ current: [], earlier: [] });
    });
});

describe('depois da resposta da Camila', () => {
    const channel = { id: 'evo', user_id: 'dono', instance_name: 'suporte', provider_type: 'EVOLUTION' };
    let seq = 0;
    function turn(over: Partial<DeliveryTurn> & { rows?: { content: string; from_me: boolean }[] } = {}) {
        const { rows, ...rest } = over;
        const fake = fakeDb(c => (c.table === 'messages' ? rows ?? [{ content: rest.textMessage ?? 'oi', from_me: false }, { content: rest.reply ?? 'Olá!', from_me: true }] : null));
        seq++;
        const t: DeliveryTurn = {
            db: fake.db,
            userId: 'dono',
            order: ORDER,
            contact: { id: `contato-${seq}`, name: 'Ana Souza' },
            phone: '5511999998888',
            conversationId: 'conversa-1',
            textMessage: 'oi',
            reply: 'Olá!',
            marks: { alert: null, handoff: null },
            alertChannel: channel,
            ownerPhone: '5598900000000',
            chatUrl: 'https://codcontrolpro.bond/dashboard/chat?contact=x',
            correlationId: 'teste',
            now: new Date('2026-12-10T13:00:00Z'),
            ...rest,
        };
        return { t, calls: fake.calls };
    }

    it('remarcar: avisa o dono e a Camila continua atendendo', async () => {
        const { t, calls } = turn({ textMessage: 'pode ser sábado?', reply: 'Anotei! A equipe vai remarcar e confirmar por aqui.', marks: { alert: 'remarcar para sábado', handoff: null } });
        expect(await afterDeliveryReply(t)).toBe('avisou_dono');
        expect(ownerMock).toHaveBeenCalledTimes(1);
        const [ch, text, phone, label] = ownerMock.mock.calls[0] as unknown as [object, string, string, string];
        expect(ch).toBe(channel);
        expect(phone).toBe('5598900000000');
        expect(label).toBe('Entrega: aviso ao dono');
        expect(text).toContain('📅 *Entrega: pedido da cliente*');
        expect(text).toContain('📝 *O que foi:* remarcar para sábado');
        expect(text).toContain('📦 *Pedido:* Body Modelador — R$');
        expect(text).toContain('entrega 11/12');
        expect(text).toContain('💬 *Mensagem:* "pode ser sábado?"');
        expect(calls.some(c => c.table === 'contacts')).toBe(false);
        expect(pushMock).not.toHaveBeenCalled();
    });

    it('cancelar: chama uma pessoa, pausa a IA e avisa o dono', async () => {
        const { t, calls } = turn({ textMessage: 'quero cancelar', reply: 'Vou chamar uma pessoa da equipe para cuidar disso.' });
        expect(await afterDeliveryReply(t)).toBe('chamou_pessoa');
        const tag = calls.find(c => c.table === 'contacts' && has(c, 'update'))!;
        expect(arg(tag, 'update')).toEqual({ ai_tag: 'HUMANO' });
        expect(tag.ops).toContainEqual(['eq', ['id', t.contact.id]]);
        expect(pushMock).toHaveBeenCalledTimes(1);
        const [, text, , label] = ownerMock.mock.calls[0] as unknown as [object, string, string, string];
        expect(label).toBe('Entrega: chamar pessoa');
        expect(text).toContain('🙋 *Entrega: a cliente precisa de uma pessoa*');
        expect(text).toContain('quer cancelar o pedido');
        expect(text).toContain('A IA foi pausada nesta conversa.');
    });

    it('a Camila disse que vai chamar uma pessoa: cumpre a promessa', async () => {
        const { t } = turn({ textMessage: 'isso tá muito estranho', reply: 'Entendo! Vou chamar uma pessoa da equipe para te ajudar.' });
        expect(await afterDeliveryReply(t)).toBe('chamou_pessoa');
        expect((ownerMock.mock.calls[0] as unknown as [object, string])[1]).toContain('a Camila disse que ia chamar uma pessoa');
    });

    it('o mesmo aviso não vai duas vezes em 2 horas', async () => {
        const first = turn({ marks: { alert: 'pagar no pix', handoff: null } });
        expect(await afterDeliveryReply(first.t)).toBe('avisou_dono');
        const again = turn({ marks: { alert: 'pagar no pix', handoff: null } });
        again.t.contact = first.t.contact;
        expect(await afterDeliveryReply(again.t)).toBeNull();
        expect(ownerMock).toHaveBeenCalledTimes(1);
    });

    it('pedido que ela já tinha feito antes (nas últimas 2 horas) não gera outro aviso', async () => {
        const { t } = turn({
            textMessage: 'não vou estar em casa mesmo',
            rows: [
                { content: 'não vou estar em casa sexta', from_me: false },
                { content: 'Qual o melhor dia?', from_me: true },
                { content: 'não vou estar em casa mesmo', from_me: false },
                { content: 'Tudo bem!', from_me: true },
            ],
        });
        expect(await afterDeliveryReply(t)).toBeNull();
        expect(ownerMock).not.toHaveBeenCalled();
    });

    it('conversa normal: nada acontece', async () => {
        const { t, calls } = turn({ textMessage: 'que horas chega?', reply: 'Sua entrega está marcada para sexta, 11/12.' });
        expect(await afterDeliveryReply(t)).toBeNull();
        expect(ownerMock).not.toHaveBeenCalled();
        expect(calls.some(c => c.table === 'contacts')).toBe(false);
    });

    it('sem WhatsApp de avisos: pausa a IA do mesmo jeito, sem mandar aviso', async () => {
        const { t, calls } = turn({ textMessage: 'quero cancelar', ownerPhone: null });
        expect(await afterDeliveryReply(t)).toBe('chamou_pessoa');
        expect(ownerMock).not.toHaveBeenCalled();
        expect(calls.some(c => c.table === 'contacts' && has(c, 'update'))).toBe(true);
    });

    it('erro no banco não derruba o atendimento', async () => {
        const { t } = turn({ textMessage: 'quero cancelar' });
        t.db = { from() { throw new Error('banco fora do ar'); } } as unknown as DeliveryTurn['db'];
        expect(await afterDeliveryReply(t)).toBeNull();
    });
});
