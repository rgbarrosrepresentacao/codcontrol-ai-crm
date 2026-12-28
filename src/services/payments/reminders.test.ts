import { describe, it, expect, vi, beforeEach } from 'vitest';

// Banco falso: grava cada consulta e responde o que o teste mandar. Nada sai para ninguém.
const holder = vi.hoisted(() => ({ client: null as unknown }));
vi.mock('@/lib/supabase-admin', () => ({ getSupabaseAdmin: () => holder.client }));
const sendMock = vi.hoisted(() => vi.fn());
const saveMock = vi.hoisted(() => vi.fn());
vi.mock('@/services/whatsapp/messages', () => ({ MessageService: { send: sendMock, save: saveMock } }));
vi.mock('@/services/whatsapp/notifications', () => ({ NotificationService: { sendSaleNotification: vi.fn() } }));
const upsertMock = vi.hoisted(() => vi.fn());
vi.mock('@/services/whatsapp/logistics', () => ({ ContactService: { upsert: upsertMock } }));
vi.mock('@/services/push/push', () => ({ notifyUser: vi.fn() }));
vi.mock('@/services/ads/meta-ads', () => ({ sendPurchaseToMeta: vi.fn() }));
const listMock = vi.hoisted(() => vi.fn());
const tplMock = vi.hoisted(() => vi.fn());
vi.mock('@/services/whatsapp/MetaProvider', () => ({
    MetaProvider: class { listTemplates = listMock; sendTemplate = tplMock; createTemplate = vi.fn(); },
}));

import { processDuePaymentReminders, queuePaymentReminder } from './reminders';
import { looksFakePhone, pickPayLink, reminderBody, reminderParams, REMINDER_TEMPLATE } from './reminder-text';
import { applyPaymentEvent } from './webhook';
import { phoneHash } from '@/services/lgpd/do-not-contact';
import { parsePaymentWebhook } from './parse';

type Op = [string, unknown[]];
interface Call { table: string; ops: Op[] }
const has = (c: Call, op: string) => c.ops.some(([o]) => o === op);
const arg = (c: Call, op: string) => c.ops.find(([o]) => o === op)![1][0];
const isEq = (c: Call, col: string, val: unknown) => c.ops.some(([o, a]) => o === 'eq' && a[0] === col && a[1] === val);

function fakeDb(respond: (call: Call) => unknown): Call[] {
    const calls: Call[] = [];
    holder.client = {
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
    return calls;
}

const USER = '11111111-1111-4111-8111-111111111111';
const OFFICIAL = '33333333-3333-4333-8333-333333333333';
const LINK = 'https://pay.kiwify.com.br/Curso1';
// 10/12/2026, 10h em São Paulo.
const NOW = new Date('2026-12-10T13:00:00Z');
const SETTINGS = { enabled: true, delay_minutes: 30, company_name: 'Doces da Ana' };
const OFFICIAL_ROW = {
    id: OFFICIAL, instance_name: 'oficial', display_name: 'WhatsApp API Oficial', status: 'connected',
    meta_config: { phone_number_id: '1', waba_id: '2' }, meta_access_token_encrypted: 'cifrado',
};
const ORDER = {
    id: 'pedido-1', status: 'aguardando_pagamento', contact_id: null, customer_name: 'maria lima', customer_phone: '5511987654320',
    product_name: 'Curso de Confeitaria', total_price: 97, raw_data: { pay_link: LINK }, created_at: '2026-12-10T12:25:00Z',
};
const DUE = { id: 'lembrete-1', user_id: USER, order_id: 'pedido-1', scheduled_for: '2026-12-10T12:55:00Z' };
const approved = [{ name: REMINDER_TEMPLATE, status: 'APPROVED', category: 'UTILITY', language: 'pt_BR', body: reminderBody('Doces da Ana') }];

beforeEach(() => {
    sendMock.mockReset();
    saveMock.mockReset();
    upsertMock.mockReset();
    listMock.mockReset();
    listMock.mockResolvedValue(approved);
    tplMock.mockReset();
    tplMock.mockResolvedValue({ success: true, message_id: 'wamid.1', wa_id: '551187654320' });
});

describe('link de pagamento do lembrete', () => {
    const products = [
        { name: 'Curso de Confeitaria', checkout_url: LINK, offers: [{ label: 'Com bônus', price: 147, link: 'https://pay.kiwify.com.br/Bonus' }] },
        { name: 'Curso de Salgados', checkout_url: 'https://pay.kiwify.com.br/Salgados', offers: null },
    ];
    it('acha pelo nome (e pela oferta do mesmo valor)', () => {
        expect(pickPayLink(products, 'curso de confeitaria', 97)).toBe(LINK);
        expect(pickPayLink(products, 'Curso de Confeitaria', 147)).toBe('https://pay.kiwify.com.br/Bonus');
    });
    it('na dúvida, não manda link errado', () => {
        expect(pickPayLink(products, 'Curso', 97)).toBeNull();
        expect(pickPayLink(products, 'Outro produto qualquer', 50)).toBeNull();
        expect(pickPayLink([products[0]], 'Nome diferente na plataforma', 50)).toBeNull();
        expect(pickPayLink([{ ...products[0], regular_price: 97 }], 'Nome diferente na plataforma', 97)).toBe(LINK);
    });
    it('sem link, o texto continua fazendo sentido; número de teste não recebe nada', () => {
        expect(reminderParams({ nome: null, produto: null, valor: null, link: null })).toEqual(['cliente', 'produto', 'valor da compra', 'o link da sua compra']);
        expect(looksFakePhone('5511999999999')).toBe(true);
        expect(looksFakePhone('5511987654320')).toBe(false);
    });
});

describe('fila do lembrete', () => {
    it('desligado: nada vai para a fila', async () => {
        const calls = fakeDb(c => (c.table === 'payment_reminder_settings' ? { ...SETTINGS, enabled: false } : null));
        expect(await queuePaymentReminder({ userId: USER, orderId: 'pedido-1', contactId: null, now: NOW })).toBe(false);
        expect(calls.some(c => c.table === 'payment_reminders')).toBe(false);
    });
    it('ligado: entra 30 minutos depois; de madrugada, só às 8h', async () => {
        const calls = fakeDb(c => (c.table === 'payment_reminder_settings' ? SETTINGS : null));
        await queuePaymentReminder({ userId: USER, orderId: 'pedido-1', contactId: null, now: NOW });
        await queuePaymentReminder({ userId: USER, orderId: 'pedido-2', contactId: null, now: new Date('2026-12-10T04:00:00Z') });
        const rows = calls.filter(c => c.table === 'payment_reminders').map(c => arg(c, 'upsert') as { scheduled_for: string });
        expect(rows.map(r => r.scheduled_for)).toEqual(['2026-12-10T13:30:00.000Z', '2026-12-10T11:00:00.000Z']);
    });
    it('a plataforma avisa Pix gerado: guarda o link no pedido e põe o lembrete na fila', async () => {
        const calls = fakeDb(c => {
            if (c.table === 'orders' && has(c, 'insert')) return { id: 'pedido-9', status: 'aguardando_pagamento', contact_id: null };
            if (c.table === 'products') return [{ name: 'Curso de Confeitaria', checkout_url: LINK, offers: null }];
            if (c.table === 'payment_reminder_settings') return SETTINGS;
            if (c.table === 'contacts') return [];
            return null;
        });
        const [ev] = parsePaymentWebhook({ webhook_event_type: 'pix_created', order_status: 'waiting_payment', order_id: 'abc', Customer: { full_name: 'Maria', mobile: '11987654320' }, Product: { product_name: 'Curso de Confeitaria' }, Commissions: { charge_amount: 9700 } });
        const r = await applyPaymentEvent(USER, ev);
        expect(r.result).toBe('Venda aguardando pagamento registrada.');
        const ins = calls.find(c => c.table === 'orders' && has(c, 'insert'))!;
        expect((arg(ins, 'insert') as { raw_data: { pay_link: string } }).raw_data.pay_link).toBe(LINK);
        const queued = calls.find(c => c.table === 'payment_reminders' && has(c, 'upsert'))!;
        expect(arg(queued, 'upsert')).toMatchObject({ user_id: USER, order_id: 'pedido-9' });
    });
});

describe('envio do lembrete', () => {
    function world(over: { order?: object; contact?: object | null; lastInbound?: string | null; event?: string; optOut?: boolean } = {}) {
        return fakeDb(c => {
            if (c.table === 'payment_reminders' && has(c, 'select') && has(c, 'lte')) return [DUE];
            if (c.table === 'payment_reminders' && has(c, 'update') && (arg(c, 'update') as { status?: string }).status === 'enviando') return [{ id: DUE.id }];
            if (c.table === 'payment_reminders' && has(c, 'select')) return [];
            if (c.table === 'payment_reminder_settings') return SETTINGS;
            if (c.table === 'whatsapp_instances') return OFFICIAL_ROW;
            if (c.table === 'orders' && has(c, 'maybeSingle')) return { ...ORDER, ...over.order };
            if (c.table === 'orders') return [];
            if (c.table === 'contacts' && has(c, 'ilike')) return over.contact ? [over.contact] : [];
            if (c.table === 'contacts') return over.contact ?? null;
            if (c.table === 'do_not_contact') return over.optOut ? [{ phone_hash: phoneHash(USER, ORDER.customer_phone) }] : [];
            if (c.table === 'payment_events') return { kind: over.event };
            if (c.table === 'messages') return over.lastInbound ? { created_at: over.lastInbound } : null;
            if (c.table === 'conversations') return { id: 'conversa-1' };
            return null;
        });
    }
    const final = (calls: Call[]) => calls.filter(c => c.table === 'payment_reminders' && has(c, 'update') && isEq(c, 'id', DUE.id))
        .map(c => arg(c, 'update') as { status: string; detail?: string }).filter(u => u.status !== 'enviando').pop();
    const run = () => processDuePaymentReminders({ now: NOW, pauseMs: () => 0 });

    it('comprou sem nunca ter conversado: vai pelo modelo, abre a conversa com o endereço da Meta', async () => {
        upsertMock.mockResolvedValue({ id: 'contato-novo', whatsapp_id: '551187654320@s.whatsapp.net', ai_tag: null, name: 'maria lima', phone: '551187654320' });
        const calls = world();
        const r = await run();
        expect(r).toMatchObject({ sent: 1, paid: 1, free: 0 });
        expect(tplMock).toHaveBeenCalledWith('5511987654320@s.whatsapp.net', REMINDER_TEMPLATE, 'pt_BR', [{ type: 'body', parameters: ['Maria', 'Curso de Confeitaria', expect.stringContaining('97,00'), LINK].map(text => ({ type: 'text', text })) }]);
        expect(upsertMock).toHaveBeenCalledWith(USER, OFFICIAL, '551187654320@s.whatsapp.net', '551187654320', 'maria lima');
        const linked = calls.find(c => c.table === 'orders' && has(c, 'update'))!;
        expect(arg(linked, 'update')).toEqual({ contact_id: 'contato-novo' });
        expect(saveMock).toHaveBeenCalledWith(expect.objectContaining({ contact_id: 'contato-novo', from_me: true, ai_generated: true, payload: { source: 'pix_reminder', via: 'modelo' } }));
        expect(final(calls)).toMatchObject({ status: 'enviado' });
        expect(sendMock).not.toHaveBeenCalled();
    });
    it('falou nas últimas 24 h: mensagem comum, de graça', async () => {
        sendMock.mockResolvedValue({ success: true, messageId: 'MSG1' });
        const contact = { id: 'contato-1', whatsapp_id: '551187654320@s.whatsapp.net', ai_tag: 'PROPOSTA_ENVIADA', name: 'Maria', phone: '551187654320' };
        world({ order: { contact_id: 'contato-1' }, contact, lastInbound: '2026-12-10T12:00:00Z' });
        const r = await run();
        expect(r).toMatchObject({ sent: 1, free: 1 });
        expect(sendMock).toHaveBeenCalledWith(OFFICIAL, contact.whatsapp_id, expect.stringContaining(LINK));
        expect(tplMock).not.toHaveBeenCalled();
    });
    it('pagou, foi recusado, pediu para sair ou está com a equipe: não manda', async () => {
        for (const [over, reason] of [
            [{ order: { status: 'pago' } }, 'já pagou'],
            [{ order: { status: 'cancelado' }, event: 'recusado' }, 'recusado'],
            [{ optOut: true }, 'não receber'],
            [{ contact: { id: 'c', whatsapp_id: '551187654320@s.whatsapp.net', ai_tag: 'HUMANO', name: 'M', phone: '551187654320' } }, 'com uma pessoa'],
        ] as const) {
            const calls = world(over);
            const r = await run();
            expect(r.skipped).toBe(1);
            expect(final(calls)?.detail).toContain(reason);
        }
        expect(tplMock).not.toHaveBeenCalled();
        expect(sendMock).not.toHaveBeenCalled();
    });
    it('Pix vencido ainda recebe (dá para gerar outro)', async () => {
        upsertMock.mockResolvedValue({ id: 'contato-novo' });
        world({ order: { status: 'cancelado' }, event: 'expirado' });
        expect((await run()).sent).toBe(1);
    });
    it('sem aprovação da Meta e sem conversa recente: registra que não saiu', async () => {
        listMock.mockResolvedValue([]);
        const calls = world();
        const r = await run();
        expect(r.failed).toBe(1);
        expect(final(calls)?.detail).toContain('ainda não foi aprovada');
        expect(tplMock).not.toHaveBeenCalled();
    });
    it('fora do horário não faz nada', async () => {
        const calls = world();
        const r = await processDuePaymentReminders({ now: new Date('2026-12-10T02:00:00Z') });
        expect(r.note).toContain('Fora do horário');
        expect(calls).toHaveLength(0);
    });
});
