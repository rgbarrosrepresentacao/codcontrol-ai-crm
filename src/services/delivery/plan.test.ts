import { describe, it, expect } from 'vitest';
import { checkBeforeSend, deliveryStage, planOnEvent, type SendCheckInput } from './plan';

const ALL_ON = { agendado: true, dia_entrega: true, nao_entregue: true };
const ALL_OFF = { agendado: false, dia_entrega: false, nao_entregue: false };
// 10/12/2026, 10h em São Paulo.
const NOW = new Date('2026-12-10T13:00:00Z');
const TODAY = '2026-12-10';

describe('em que pé está a entrega', () => {
    it.each([
        ['Agendado', 'agendado'],
        ['Reagendado', 'agendado'],
        ['A reagendar', 'a_reagendar'],
        ['Frustrado', 'frustrado'],
        ['Completo', 'entregue'],
        ['Cancelado', 'cancelado'],
        ['Reembolsado', 'cancelado'],
        ['Em rota', 'em_andamento'],
        ['Atrasado', 'em_andamento'],
        ['Em separação', 'em_andamento'],
        ['Estoque insuficiente', 'outro'],
        ['', 'outro'],
    ])('%s → %s', (raw, stage) => {
        expect(deliveryStage(raw)).toBe(stage);
    });
});

describe('quando a Logzz avisa', () => {
    const base = { prevRaw: null, orderStatus: 'lancado', today: TODAY, now: NOW, on: ALL_ON };

    it('agendado para amanhã: mensagem agora e outra no dia, às 8h', () => {
        const p = planOnEvent({ ...base, raw: 'Agendado', deliveryDate: '2026-12-11' });
        expect(p.queue).toEqual([
            { kind: 'agendado', ref: '2026-12-11', scheduledFor: NOW },
            { kind: 'dia_entrega', ref: '2026-12-11', scheduledFor: new Date('2026-12-11T11:00:00Z') },
        ]);
        expect(p.drops).toContainEqual({ kinds: ['agendado', 'dia_entrega'], keepRef: '2026-12-11', reason: 'A entrega mudou para 11/12.' });
        expect(p.drops).toContainEqual({ kinds: ['nao_entregue'], keepRef: null, reason: 'O pedido já foi remarcado.' });
        expect(p.newFailure).toBe(false);
    });

    it('agendado às 22h: a mensagem espera as 8h do outro dia', () => {
        const night = new Date('2026-12-11T01:00:00Z'); // 22h do dia 10
        const p = planOnEvent({ ...base, now: night, raw: 'Agendado', deliveryDate: '2026-12-12' });
        expect(p.queue[0]).toEqual({ kind: 'agendado', ref: '2026-12-12', scheduledFor: new Date('2026-12-11T11:00:00Z') });
    });

    it('entrega hoje: vai só a mensagem do dia (agora, porque já passou das 8h)', () => {
        const p = planOnEvent({ ...base, raw: 'Agendado', deliveryDate: TODAY });
        expect(p.queue).toEqual([{ kind: 'dia_entrega', ref: TODAY, scheduledFor: NOW }]);
    });

    it('entrega hoje com a mensagem do dia desligada: vai a de agendado', () => {
        const p = planOnEvent({ ...base, on: { ...ALL_ON, dia_entrega: false }, raw: 'Agendado', deliveryDate: TODAY });
        expect(p.queue.map(q => q.kind)).toEqual(['agendado']);
    });

    it('sem data ou com data que já passou: nenhuma mensagem', () => {
        expect(planOnEvent({ ...base, raw: 'Agendado', deliveryDate: null }).queue).toEqual([]);
        expect(planOnEvent({ ...base, raw: 'Agendado', deliveryDate: '2026-12-09' }).queue).toEqual([]);
    });

    it('em rota: só garante a mensagem do dia', () => {
        const p = planOnEvent({ ...base, raw: 'Em rota', deliveryDate: '2026-12-11' });
        expect(p.queue.map(q => q.kind)).toEqual(['dia_entrega']);
    });

    it('frustrou: mensagem de remarcar, tira as outras da fila e avisa o dono uma vez', () => {
        const p = planOnEvent({ ...base, raw: 'Frustrado', prevRaw: 'Em rota', orderStatus: 'frustrado', deliveryDate: TODAY });
        expect(p.queue).toEqual([{ kind: 'nao_entregue', ref: TODAY, scheduledFor: NOW }]);
        expect(p.drops).toEqual([{ kinds: ['agendado', 'dia_entrega'], keepRef: null, reason: 'A entrega não deu certo.' }]);
        expect(p.newFailure).toBe(true);
        // "Frustrado" depois de "A reagendar": o dono já foi avisado.
        expect(planOnEvent({ ...base, raw: 'Frustrado', prevRaw: 'A reagendar', orderStatus: 'frustrado', deliveryDate: TODAY }).newFailure).toBe(false);
    });

    it('entregue ou cancelado: nada de mensagem e a fila do pedido é limpa', () => {
        const p = planOnEvent({ ...base, raw: 'Completo', orderStatus: 'entregue', deliveryDate: TODAY });
        expect(p.queue).toEqual([]);
        expect(p.drops).toEqual([{ kinds: ['agendado', 'dia_entrega', 'nao_entregue'], keepRef: null, reason: 'O pedido foi entregue.' }]);
        expect(planOnEvent({ ...base, raw: 'Cancelado', orderStatus: 'cancelado', deliveryDate: TODAY }).drops[0].reason).toBe('O pedido foi cancelado.');
    });

    it('tudo desligado: nenhuma mensagem na fila', () => {
        expect(planOnEvent({ ...base, on: ALL_OFF, raw: 'Agendado', deliveryDate: '2026-12-11' }).queue).toEqual([]);
        expect(planOnEvent({ ...base, on: ALL_OFF, raw: 'Frustrado', orderStatus: 'frustrado', deliveryDate: TODAY }).queue).toEqual([]);
    });
});

describe('na hora de mandar', () => {
    const ok: SendCheckInput = {
        kind: 'agendado', ref: '2026-12-11', scheduledFor: NOW, now: NOW, today: TODAY,
        orderStatus: 'lancado', orderDeliveryDate: '2026-12-11', orderRaw: 'Agendado',
        contactTag: 'COMPRADOR', hasJid: true, sentTodayForOrder: false, on: ALL_ON,
    };

    it('pedido em dia: manda', () => {
        expect(checkBeforeSend(ok)).toEqual({ action: 'send' });
    });

    it.each<[string, Partial<SendCheckInput>, string]>([
        ['interruptor desligado', { on: { ...ALL_ON, agendado: false } }, 'Este aviso foi desligado.'],
        ['cliente pediu para parar', { contactTag: 'OPT_OUT' }, 'A cliente pediu para não receber mensagens.'],
        ['sem conversa no CRM', { hasJid: false }, 'O pedido não tem conversa no CRM.'],
        ['já entregue', { orderStatus: 'entregue' }, 'O pedido já foi entregue.'],
        ['cancelado', { orderStatus: 'cancelado' }, 'O pedido foi cancelado.'],
        ['data mudou', { orderDeliveryDate: '2026-12-12' }, 'A data da entrega mudou.'],
        ['entrega frustrou', { orderStatus: 'frustrado', orderRaw: 'Frustrado' }, 'A entrega não deu certo.'],
        ['parado na fila', { scheduledFor: new Date(NOW.getTime() - 49 * 3_600_000) }, 'O aviso ficou parado mais de 2 dias.'],
    ])('não manda: %s', (_name, patch, reason) => {
        expect(checkBeforeSend({ ...ok, ...patch })).toEqual({ action: 'skip', reason });
    });

    it('agendado para hoje com a mensagem do dia ligada: não repete', () => {
        expect(checkBeforeSend({ ...ok, ref: TODAY, orderDeliveryDate: TODAY })).toEqual({ action: 'skip', reason: 'A entrega é hoje: vai o aviso do dia.' });
    });

    it('no máximo 1 por dia: o agendado fica para amanhã às 8h; o do dia não sai', () => {
        expect(checkBeforeSend({ ...ok, sentTodayForOrder: true })).toEqual({
            action: 'later', until: new Date('2026-12-11T11:00:00Z'), reason: 'A cliente já recebeu um aviso hoje; vai amanhã.',
        });
        expect(checkBeforeSend({ ...ok, kind: 'dia_entrega', ref: TODAY, orderDeliveryDate: TODAY, sentTodayForOrder: true }))
            .toEqual({ action: 'skip', reason: 'A cliente já recebeu um aviso hoje.' });
    });

    it('mensagem do dia antes da hora: espera as 8h do dia da entrega', () => {
        expect(checkBeforeSend({ ...ok, kind: 'dia_entrega' })).toEqual({
            action: 'later', until: new Date('2026-12-11T11:00:00Z'), reason: 'Ainda não é o dia da entrega.',
        });
    });

    it('não conseguiu entregar: urgente, mesmo com outro aviso hoje; não sai se já remarcou', () => {
        const failed = { ...ok, kind: 'nao_entregue' as const, ref: TODAY, orderStatus: 'frustrado', orderRaw: 'Frustrado', sentTodayForOrder: true };
        expect(checkBeforeSend(failed)).toEqual({ action: 'send' });
        expect(checkBeforeSend({ ...failed, orderStatus: 'lancado', orderRaw: 'A reagendar' })).toEqual({ action: 'send' });
        expect(checkBeforeSend({ ...failed, orderStatus: 'lancado', orderRaw: 'Reagendado' })).toEqual({ action: 'skip', reason: 'O pedido já foi remarcado.' });
    });
});
