import { describe, it, expect, vi, beforeEach } from 'vitest';

// Banco falso: grava cada consulta e responde o que o teste mandar.
const holder = vi.hoisted(() => ({ client: null as unknown }));
vi.mock('@/lib/supabase-admin', () => ({ getSupabaseAdmin: () => holder.client }));
const sendMock = vi.hoisted(() => vi.fn());
const saveMock = vi.hoisted(() => vi.fn());
vi.mock('@/services/whatsapp/messages', () => ({ MessageService: { send: sendMock, save: saveMock } }));
const ownerMock = vi.hoisted(() => vi.fn(async () => true));
vi.mock('@/services/whatsapp/notifications', () => ({ NotificationService: { sendSaleNotification: ownerMock } }));

import { onLogzzOrderEvent, processDueNotices, saveNoticeSettings, settingsFromRow, settingsProblem } from './notices';

type Op = [string, unknown[]];
interface Call { table: string; ops: Op[] }
const has = (c: Call, op: string) => c.ops.some(([o]) => o === op);
const arg = (c: Call, op: string) => c.ops.find(([o]) => o === op)![1][0];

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
const SUPPORT = '22222222-2222-4222-8222-222222222222';
const SETTINGS = {
    support_instance_id: SUPPORT, company_name: 'RG Representações',
    send_scheduled: true, send_delivery_day: true, send_not_delivered: true, alert_owner: true,
    text_scheduled: null, text_delivery_day: null, text_not_delivered: null,
};
const ORDER = {
    id: 'pedido-1', status: 'lancado', delivery_date: null, logzz_status: null, contact_id: 'contato-1',
    customer_name: 'ana souza', customer_phone: '5511999998888', product_name: 'Body Modelador', total_price: 197,
};
// 10/12/2026, 10h em São Paulo.
const NOW = new Date('2026-12-10T13:00:00Z');

beforeEach(() => {
    sendMock.mockReset();
    saveMock.mockReset();
    ownerMock.mockClear();
});

describe('aviso da Logzz → fila de mensagens', () => {
    it('agendado: guarda a data no pedido e põe as duas mensagens na fila', async () => {
        const calls = fakeDb(c => {
            if (c.table === 'orders' && has(c, 'select')) return ORDER;
            if (c.table === 'delivery_notice_settings') return SETTINGS;
            if (c.table === 'delivery_notices' && has(c, 'upsert')) return [{ kind: 'agendado' }, { kind: 'dia_entrega' }];
            return null;
        });
        const note = await onLogzzOrderEvent({ userId: USER, orderId: 'pedido-1', raw: 'Agendado', orderStatus: 'lancado', deliveryDate: '2026-12-11', now: NOW });
        expect(note).toBe('Mensagem "Pedido agendado" na fila; mensagem "Dia da entrega" na fila.');

        const up = calls.find(c => c.table === 'orders' && has(c, 'update'))!;
        expect(arg(up, 'update')).toMatchObject({ logzz_status: 'Agendado', delivery_date: '2026-12-11' });
        expect(up.ops).toContainEqual(['eq', ['user_id', USER]]);

        const queued = calls.find(c => c.table === 'delivery_notices' && has(c, 'upsert'))!;
        expect(arg(queued, 'upsert')).toEqual([
            { user_id: USER, order_id: 'pedido-1', contact_id: 'contato-1', kind: 'agendado', ref: '2026-12-11', scheduled_for: NOW.toISOString() },
            { user_id: USER, order_id: 'pedido-1', contact_id: 'contato-1', kind: 'dia_entrega', ref: '2026-12-11', scheduled_for: '2026-12-11T11:00:00.000Z' },
        ]);
        expect(queued.ops.find(([o]) => o === 'upsert')![1][1]).toEqual({ onConflict: 'order_id,kind,ref', ignoreDuplicates: true });
        expect(ownerMock).not.toHaveBeenCalled();
    });

    it('frustrou: avisa o dono e põe a mensagem de remarcar na fila', async () => {
        fakeDb(c => {
            if (c.table === 'orders' && has(c, 'select')) return { ...ORDER, logzz_status: 'Em rota', delivery_date: '2026-12-10' };
            if (c.table === 'delivery_notice_settings') return SETTINGS;
            if (c.table === 'delivery_notices' && has(c, 'upsert')) return [{ kind: 'nao_entregue' }];
            if (c.table === 'profiles') return { notification_whatsapp: '5598900000000' };
            if (c.table === 'whatsapp_instances') return [{ id: SUPPORT, user_id: USER, instance_name: 'suporte', provider_type: 'EVOLUTION', status: 'connected' }];
            return null;
        });
        const note = await onLogzzOrderEvent({ userId: USER, orderId: 'pedido-1', raw: 'Frustrado', orderStatus: 'frustrado', deliveryDate: null, now: NOW });
        expect(note).toBe('Mensagem "Não conseguiu entregar" na fila; dono avisado no WhatsApp.');
        expect(ownerMock).toHaveBeenCalledTimes(1);
        const [channel, text, phone] = ownerMock.mock.calls[0] as unknown as [{ id: string }, string, string];
        expect(channel.id).toBe(SUPPORT);
        expect(phone).toBe('5598900000000');
        expect(text).toContain('Entrega não deu certo');
        expect(text).toContain('O suporte vai mandar mensagem');
    });

    it('pedido sem conversa no CRM: nada vai para a fila', async () => {
        const calls = fakeDb(c => {
            if (c.table === 'orders' && has(c, 'select')) return { ...ORDER, contact_id: null };
            if (c.table === 'delivery_notice_settings') return SETTINGS;
            return null;
        });
        const note = await onLogzzOrderEvent({ userId: USER, orderId: 'pedido-1', raw: 'Agendado', orderStatus: 'lancado', deliveryDate: '2026-12-11', now: NOW });
        expect(note).toBe('Pedido sem conversa no CRM: nenhuma mensagem para a cliente.');
        expect(calls.some(c => c.table === 'delivery_notices' && has(c, 'upsert'))).toBe(false);
    });
});

describe('envio da fila (cron)', () => {
    const DUE = { id: 'aviso-1', user_id: USER, order_id: 'pedido-1', kind: 'agendado', ref: '2026-12-11', scheduled_for: NOW.toISOString() };
    function world(over: { order?: object; contact?: object; hook?: object; instance?: object; claimed?: boolean } = {}) {
        return fakeDb(c => {
            if (c.table === 'delivery_notices' && has(c, 'select') && has(c, 'lte')) return [DUE];
            if (c.table === 'delivery_notices' && has(c, 'update') && arg(c, 'update') && (arg(c, 'update') as { status?: string }).status === 'enviando') return over.claimed === false ? [] : [{ id: 'aviso-1' }];
            if (c.table === 'delivery_notices' && has(c, 'gte')) return [];
            if (c.table === 'delivery_notice_settings') return SETTINGS;
            if (c.table === 'logzz_webhooks') return over.hook ?? { auto_update: true };
            if (c.table === 'whatsapp_instances') return over.instance ?? { id: SUPPORT, instance_name: 'suporte', provider_type: 'EVOLUTION', status: 'connected' };
            if (c.table === 'orders') return over.order ?? { ...ORDER, delivery_date: '2026-12-11', logzz_status: 'Agendado' };
            if (c.table === 'contacts') return over.contact ?? { id: 'contato-1', whatsapp_id: '551199998888@s.whatsapp.net', ai_tag: 'COMPRADOR', name: 'Ana' };
            if (c.table === 'conversations') return { id: 'conversa-1' };
            return null;
        });
    }
    // Última mudança feita neste aviso (fora a de "pegar para enviar").
    const final = (calls: Call[]) => calls.filter(c => c.table === 'delivery_notices' && has(c, 'update') && c.ops.some(([o, a]) => o === 'eq' && a[0] === 'id'))
        .map(c => arg(c, 'update') as { status: string; detail?: string }).filter(u => u.status !== 'enviando').pop();

    it('fora do horário não faz nada', async () => {
        const calls = world();
        const r = await processDueNotices({ now: new Date('2026-12-10T10:00:00Z'), pauseMs: () => 0 }); // 7h
        expect(r.note).toContain('Fora do horário');
        expect(calls).toHaveLength(0);
    });

    it('manda pelo número de suporte, grava na conversa e marca como enviado', async () => {
        sendMock.mockResolvedValue({ success: true, messageId: 'MSG1' });
        const calls = world();
        const r = await processDueNotices({ now: NOW, pauseMs: () => 0 });
        expect(r).toMatchObject({ sent: 1, skipped: 0, failed: 0 });
        expect(sendMock).toHaveBeenCalledTimes(1);
        const [instanceId, jid, text] = sendMock.mock.calls[0];
        expect(instanceId).toBe(SUPPORT);
        expect(jid).toBe('551199998888@s.whatsapp.net');
        expect(text).toBe('Bom dia, Ana! Aqui é do suporte da RG Representações. 😊 Seu pedido de Body Modelador foi agendado para sexta-feira, 11/12. O pagamento é na entrega: R$ 197,00. Vai ter alguém no endereço para receber?');
        expect(saveMock).toHaveBeenCalledWith(expect.objectContaining({ conversation_id: 'conversa-1', instance_id: SUPPORT, from_me: true, ai_generated: false, message_id: 'MSG1', content: text }));
        expect(final(calls)).toMatchObject({ status: 'enviado', detail: null });
    });

    it('cliente pediu para parar: não manda', async () => {
        const calls = world({ contact: { id: 'contato-1', whatsapp_id: '551199998888@s.whatsapp.net', ai_tag: 'OPT_OUT', name: 'Ana' } });
        const r = await processDueNotices({ now: NOW, pauseMs: () => 0 });
        expect(r.skipped).toBe(1);
        expect(sendMock).not.toHaveBeenCalled();
        expect(final(calls)).toEqual({ status: 'pulado', detail: 'A cliente pediu para não receber mensagens.' });
    });

    it('"atualizar sozinho" desligado: não manda', async () => {
        const calls = world({ hook: { auto_update: false } });
        await processDueNotices({ now: NOW, pauseMs: () => 0 });
        expect(sendMock).not.toHaveBeenCalled();
        expect(final(calls)).toEqual({ status: 'pulado', detail: 'O "atualizar sozinho" da Logzz está desligado.' });
    });

    it('número de suporte desconectado: o aviso espera na fila', async () => {
        const calls = world({ instance: { id: SUPPORT, instance_name: 'suporte', provider_type: 'EVOLUTION', status: 'disconnected' } });
        const r = await processDueNotices({ now: NOW, pauseMs: () => 0 });
        expect(r.waiting).toBe(1);
        expect(sendMock).not.toHaveBeenCalled();
        expect(final(calls)).toBeUndefined();
    });

    it('nunca pelo número da API Oficial', async () => {
        const calls = world({ instance: { id: SUPPORT, instance_name: 'oficial', provider_type: 'META', status: 'connected' } });
        await processDueNotices({ now: NOW, pauseMs: () => 0 });
        expect(sendMock).not.toHaveBeenCalled();
        expect(final(calls)).toEqual({ status: 'pulado', detail: 'Sem número de suporte da Evolution escolhido.' });
    });

    it('falha no envio fica marcada', async () => {
        sendMock.mockResolvedValue({ success: false, error: 'Evolution fora do ar' });
        const calls = world();
        const r = await processDueNotices({ now: NOW, pauseMs: () => 0 });
        expect(r.failed).toBe(1);
        expect(saveMock).not.toHaveBeenCalled();
        expect(final(calls)).toEqual({ status: 'falhou', detail: 'Não saiu pelo número de suporte: Evolution fora do ar' });
    });

    it('outra rodada já pegou o aviso: não manda duas vezes', async () => {
        world({ claimed: false });
        await processDueNotices({ now: NOW, pauseMs: () => 0 });
        expect(sendMock).not.toHaveBeenCalled();
    });
});

describe('números do suporte e de vendas', () => {
    it('salva só os números, com o 55 na frente', async () => {
        const calls = fakeDb(() => null);
        const s = { ...settingsFromRow(null), supportPhone: '(11) 91234-5678', salesPhone: '' };
        expect(await settingsProblem(USER, s)).toBeNull();
        await saveNoticeSettings(USER, s);
        const up = calls.find(c => c.table === 'delivery_notice_settings' && has(c, 'upsert'))!;
        expect(arg(up, 'upsert')).toMatchObject({ support_phone: '5511912345678', sales_phone: null });
        expect(settingsFromRow({ support_phone: '5511912345678', sales_phone: 'lixo' })).toMatchObject({ supportPhone: '5511912345678', salesPhone: null });
    });

    it('recusa número errado', async () => {
        fakeDb(() => null);
        expect(await settingsProblem(USER, { ...settingsFromRow(null), salesPhone: '1234' })).toContain('WhatsApp de vendas parece errado');
    });
});
