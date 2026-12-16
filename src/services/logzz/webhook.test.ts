import { describe, it, expect, vi } from 'vitest';

// Banco falso: grava cada consulta e responde o que o teste mandar.
const holder = vi.hoisted(() => ({ client: null as unknown }));
vi.mock('@/lib/supabase-admin', () => ({ getSupabaseAdmin: () => holder.client }));
const deliveryMock = vi.hoisted(() => vi.fn<(input: unknown) => Promise<string | null>>(async () => null));
vi.mock('@/services/delivery/notices', () => ({ onLogzzOrderEvent: deliveryMock }));

import { processLogzzEvent, looksLikeWebhookToken, webhookUrl } from './webhook';

type Op = [string, unknown[]];
interface Call { table: string; ops: Op[] }

function fakeDb(respond: (call: Call) => { data: unknown; error: null }): Call[] {
    const calls: Call[] = [];
    holder.client = {
        from(table: string) {
            const call: Call = { table, ops: [] };
            calls.push(call);
            const builder: Record<string, unknown> = new Proxy({}, {
                get(_t, prop) {
                    if (prop === 'then') return (res: (v: unknown) => unknown) => Promise.resolve(respond(call)).then(res);
                    return (...args: unknown[]) => { call.ops.push([String(prop), args]); return builder; };
                },
            });
            return builder;
        },
    };
    return calls;
}

const USER = '11111111-1111-4111-8111-111111111111';
const ORDER = { id: 'pedido-1', status: 'lancado', customer_phone: '5511999998888', created_at: '2026-12-01T00:00:00Z', logzz_order_id: null };
const isSelectOrders = (c: Call) => c.table === 'orders' && c.ops.some(([o]) => o === 'select');
const updates = (calls: Call[]) => calls.filter(c => c.table === 'orders' && c.ops.some(([o]) => o === 'update'));

describe('aviso da Logzz', () => {
    it('só escutando: guarda o aviso e não mexe no pedido', async () => {
        const calls = fakeDb(c => ({ data: isSelectOrders(c) ? [ORDER] : null, error: null }));
        const r = await processLogzzEvent(USER, { status: 'Entregue', client: { phone: '(11) 99999-8888' } }, false);
        expect(r.applied).toBe(false);
        expect(r.result).toContain('Só escutando');
        expect(updates(calls)).toHaveLength(0);
        const saved = calls.find(c => c.table === 'logzz_webhook_events' && c.ops.some(([o]) => o === 'insert'))!;
        expect(saved.ops.find(([o]) => o === 'insert')![1][0]).toMatchObject({ user_id: USER, status_raw: 'Entregue', mapped_status: 'entregue', phone_tail: '(11) ****-8888', applied: false, matched_order_id: 'pedido-1' });
    });

    it('atualizar sozinho: marca o pedido certo, só na conta do dono, e liga ao pedido da Logzz', async () => {
        const calls = fakeDb(c => ({ data: isSelectOrders(c) ? [ORDER] : null, error: null }));
        const r = await processLogzzEvent(USER, { status: 'Entregue', order_id: 'LZ-9', phone: '11999998888' }, true);
        expect(r).toMatchObject({ applied: true, mappedStatus: 'entregue', orderId: 'pedido-1' });
        const up = updates(calls)[0];
        expect(up.ops.find(([o]) => o === 'update')![1][0]).toEqual({ status: 'entregue', logzz_order_id: 'LZ-9' });
        expect(up.ops).toContainEqual(['eq', ['user_id', USER]]);
        expect(calls.find(isSelectOrders)!.ops).toContainEqual(['eq', ['user_id', USER]]);
    });

    it('pedido só da Logzz + cliente que conversou com a conta: cria o pedido ligado à conversa', async () => {
        const CONTACT = { id: 'contato-1', name: 'Maria', push_name: null, phone: '5511999998888' };
        const created = { id: 'novo-1', status: 'lancado', customer_phone: '5511999998888', created_at: '2026-12-15T00:00:00Z', logzz_order_id: 'LZ-7' };
        const calls = fakeDb(c => {
            const insert = c.ops.find(([o]) => o === 'insert');
            if (c.table === 'orders' && insert) return { data: created, error: null };
            if (isSelectOrders(c)) return { data: [], error: null };
            if (c.table === 'contacts') return { data: [CONTACT], error: null };
            return { data: null, error: null };
        });
        const r = await processLogzzEvent(USER, {
            order_status: 'Agendado', order_number: 'LZ-7', client_phone: '(11) 99999-8888', client_name: 'Maria Silva', order_final_price: '179,99',
            products: { main: { product_name: 'Macaquinho', quantity: 2, variations: [{ quantity: 1, product_name: 'Macaquinho-G-Preto' }] } },
        }, true);
        expect(r).toMatchObject({ applied: true, orderId: 'novo-1' });
        expect(r.result).toContain('Pedido criado no CRM');
        const ins = calls.find(c => c.table === 'orders' && c.ops.some(([o]) => o === 'insert'))!;
        expect(ins.ops.find(([o]) => o === 'insert')![1][0]).toMatchObject({
            user_id: USER, contact_id: 'contato-1', status: 'lancado', product_name: 'Macaquinho', variation: 'G-Preto',
            total_price: 179.99, customer_name: 'Maria Silva', logzz_order_id: 'LZ-7', notification_status: 'desligado',
        });
        expect(calls.find(c => c.table === 'contacts')!.ops).toContainEqual(['eq', ['user_id', USER]]);
    });

    it('pedido só da Logzz sem conversa com esse telefone: não cria nada', async () => {
        const calls = fakeDb(c => ({ data: c.table === 'orders' || c.table === 'contacts' ? [] : null, error: null }));
        const r = await processLogzzEvent(USER, { order_status: 'Agendado', client_phone: '11999998888' }, true);
        expect(r.applied).toBe(false);
        expect(r.result).toContain('Nenhum pedido do CRM');
        expect(calls.some(c => c.table === 'orders' && c.ops.some(([o]) => o === 'insert'))).toBe(false);
    });

    it('pedido só da Logzz, mas só escutando: não cria nada', async () => {
        const calls = fakeDb(c => ({ data: c.table === 'contacts' ? [{ id: 'c', phone: '5511999998888' }] : [], error: null }));
        const r = await processLogzzEvent(USER, { order_status: 'Agendado', client_phone: '11999998888' }, false);
        expect(r.applied).toBe(false);
        expect(calls.some(c => c.table === 'orders' && c.ops.some(([o]) => o === 'insert'))).toBe(false);
    });

    it('situação desconhecida não muda nada, mesmo ligado', async () => {
        const calls = fakeDb(c => ({ data: isSelectOrders(c) ? [ORDER] : null, error: null }));
        const r = await processLogzzEvent(USER, { status: 'Pendente', phone: '11999998888' }, true);
        expect(r.applied).toBe(false);
        expect(r.result).toContain('ainda não é conhecida');
        expect(updates(calls)).toHaveLength(0);
    });

    it('pedido secundário: só guarda, mesmo com atualizar sozinho ligado', async () => {
        const calls = fakeDb(c => ({ data: isSelectOrders(c) ? [ORDER] : null, error: null }));
        const r = await processLogzzEvent(USER, { order_status: 'Cancelado', order_number: 'S-2', main_order_number: 'M-1', second_order: true, client_phone: '11999998888' }, true);
        expect(r.applied).toBe(false);
        expect(r.result).toContain('secundário');
        expect(updates(calls)).toHaveLength(0);
    });

    it('só escutando, pedido já entregue: avisa que nada mudaria', async () => {
        fakeDb(c => ({ data: isSelectOrders(c) ? [{ ...ORDER, status: 'entregue' }] : null, error: null }));
        const r = await processLogzzEvent(USER, { order_status: 'Agendado', client_phone: '11999998888' }, false);
        expect(r.result).toBe('Só escutando: o pedido já está "Entregue"; nada mudaria.');
    });

    it('estoque insuficiente: avisa e não mexe no pedido', async () => {
        const calls = fakeDb(c => ({ data: isSelectOrders(c) ? [ORDER] : null, error: null }));
        const r = await processLogzzEvent(USER, { order_status: 'Estoque insuficiente', order_number: 'LZ-5', client_phone: '11999998888' }, true);
        expect(r.applied).toBe(false);
        expect(r.result).toContain('falta estoque');
        expect(updates(calls).filter(c => c.ops.some(([o, a]) => o === 'update' && (a[0] as Record<string, unknown>).status))).toHaveLength(0);
    });

    it('avisos de entrega: com atualizar sozinho ligado, passa a data e a situação nova', async () => {
        deliveryMock.mockClear();
        deliveryMock.mockResolvedValueOnce('Mensagem "Pedido agendado" na fila.');
        fakeDb(c => ({ data: isSelectOrders(c) ? [{ ...ORDER, status: 'lancar' }] : null, error: null }));
        const r = await processLogzzEvent(USER, { order_status: 'Agendado', order_number: 'LZ-7', client_phone: '11999998888', date_delivery: '2026-12-13 23:00:45' }, true);
        expect(deliveryMock).toHaveBeenCalledWith({ userId: USER, orderId: 'pedido-1', raw: 'Agendado', orderStatus: 'lancado', deliveryDate: '2026-12-13' });
        expect(r.result).toBe('Pedido marcado como "Lançado". Mensagem "Pedido agendado" na fila.');
    });

    it('avisos de entrega: só escutando ou pedido secundário não mexem na fila', async () => {
        deliveryMock.mockClear();
        fakeDb(c => ({ data: isSelectOrders(c) ? [ORDER] : null, error: null }));
        await processLogzzEvent(USER, { order_status: 'Agendado', client_phone: '11999998888', date_delivery: '2026-12-13 10:00:00' }, false);
        await processLogzzEvent(USER, { order_status: 'Agendado', second_order: true, main_order_number: 'M-1', client_phone: '11999998888' }, true);
        expect(deliveryMock).not.toHaveBeenCalled();
    });

    it('link com formato certo', () => {
        expect(looksLikeWebhookToken('a'.repeat(43))).toBe(true);
        expect(looksLikeWebhookToken('curto')).toBe(false);
        expect(webhookUrl('abc', 'https://x.com/')).toBe('https://x.com/api/logzz/webhook/abc');
    });
});
