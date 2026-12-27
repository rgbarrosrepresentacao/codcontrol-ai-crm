import { describe, it, expect, vi, beforeEach } from 'vitest';

// Banco falso: grava cada consulta e responde o que o teste mandar.
const holder = vi.hoisted(() => ({ client: null as unknown }));
vi.mock('@/lib/supabase-admin', () => ({ getSupabaseAdmin: () => holder.client }));
const sendMock = vi.hoisted(() => vi.fn());
const saveMock = vi.hoisted(() => vi.fn());
vi.mock('@/services/whatsapp/messages', () => ({ MessageService: { send: sendMock, save: saveMock } }));
const ownerMock = vi.hoisted(() => vi.fn(async () => true));
vi.mock('@/services/whatsapp/notifications', () => ({ NotificationService: { sendSaleNotification: ownerMock } }));
// Meta falsa: modelos da conta, envio de modelo e pedido de aprovação.
const listMock = vi.hoisted(() => vi.fn());
const tplMock = vi.hoisted(() => vi.fn());
const createMock = vi.hoisted(() => vi.fn());
vi.mock('@/services/whatsapp/MetaProvider', () => ({
    MetaProvider: class { listTemplates = listMock; sendTemplate = tplMock; createTemplate = createMock; },
}));

import { noticeOverview, onLogzzOrderEvent, processDueNotices, requestTemplates, saveNoticeSettings, sendTestNotice, settingsFromRow, settingsProblem } from './notices';
import { NOTICE_KINDS, TEMPLATE_NAME, templateBody, type NoticeKind } from './notice-text';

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
const EVOLUTION = '22222222-2222-4222-8222-222222222222';
const OFFICIAL = '33333333-3333-4333-8333-333333333333';
const SETTINGS = {
    company_name: 'RG Representações',
    send_scheduled: true, send_delivery_day: true, send_not_delivered: true, alert_owner: true,
};
const OFFICIAL_ROW = {
    id: OFFICIAL, instance_name: 'oficial', display_name: 'WhatsApp API Oficial', status: 'connected',
    meta_config: { phone_number_id: '1', waba_id: '2' }, meta_access_token_encrypted: 'cifrado',
};
const ORDER = {
    id: 'pedido-1', status: 'lancado', delivery_date: null, logzz_status: null, contact_id: 'contato-1',
    customer_name: 'ana souza', customer_phone: '5511999998888', product_name: 'Body Modelador', total_price: 197,
};
// 10/12/2026, 10h em São Paulo.
const NOW = new Date('2026-12-10T13:00:00Z');

/** Modelos da conta na Meta: aprovados, a não ser que o teste diga outra coisa (null = não existe). */
function metaTemplates(status: Partial<Record<NoticeKind, string | null>> = {}) {
    return NOTICE_KINDS.filter(k => status[k] !== null).map(k => ({
        name: TEMPLATE_NAME[k], status: status[k] ?? 'APPROVED', category: 'UTILITY', language: 'pt_BR', body: templateBody(k, 'RG Representações'),
    }));
}

beforeEach(() => {
    sendMock.mockReset();
    saveMock.mockReset();
    ownerMock.mockClear();
    listMock.mockReset();
    listMock.mockResolvedValue(metaTemplates());
    tplMock.mockReset();
    createMock.mockReset();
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

    it('frustrou: avisa o dono pela Evolution e põe a mensagem de remarcar na fila', async () => {
        fakeDb(c => {
            if (c.table === 'orders' && has(c, 'select')) return { ...ORDER, logzz_status: 'Em rota', delivery_date: '2026-12-10' };
            if (c.table === 'delivery_notice_settings') return SETTINGS;
            if (c.table === 'delivery_notices' && has(c, 'upsert')) return [{ kind: 'nao_entregue' }];
            if (c.table === 'profiles') return { notification_whatsapp: '5598900000000' };
            if (c.table === 'whatsapp_instances') return [
                { id: OFFICIAL, user_id: USER, instance_name: 'oficial', provider_type: 'META', status: 'connected' },
                { id: EVOLUTION, user_id: USER, instance_name: 'suporte', provider_type: 'EVOLUTION', status: 'connected' },
            ];
            return null;
        });
        const note = await onLogzzOrderEvent({ userId: USER, orderId: 'pedido-1', raw: 'Frustrado', orderStatus: 'frustrado', deliveryDate: null, now: NOW });
        expect(note).toBe('Mensagem "Não conseguiu entregar" na fila; dono avisado no WhatsApp.');
        expect(ownerMock).toHaveBeenCalledTimes(1);
        const [channel, text, phone] = ownerMock.mock.calls[0] as unknown as [{ id: string }, string, string];
        expect(channel.id).toBe(EVOLUTION);
        expect(phone).toBe('5598900000000');
        expect(text).toContain('Entrega não deu certo');
        expect(text).toContain('pelo número oficial');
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

describe('envio da fila (cron) pelo número oficial', () => {
    const DUE = { id: 'aviso-1', user_id: USER, order_id: 'pedido-1', kind: 'agendado', ref: '2026-12-11', scheduled_for: NOW.toISOString() };
    const TEXT = 'Olá, Ana! Aqui é da RG Representações. 😊 Seu pedido de Body Modelador foi agendado para sexta-feira, 11/12. O pagamento é na entrega: R$ 197,00. Vai ter alguém no endereço para receber?';
    const CONTACT = { id: 'contato-1', whatsapp_id: '551199998888@s.whatsapp.net', ai_tag: 'COMPRADOR', name: 'Ana' };
    function world(over: { contact?: object; hook?: object; official?: object | null; claimed?: boolean; lastInbound?: string | null } = {}) {
        return fakeDb(c => {
            if (c.table === 'delivery_notices' && has(c, 'select') && has(c, 'lte')) return [DUE];
            if (c.table === 'delivery_notices' && has(c, 'update') && (arg(c, 'update') as { status?: string }).status === 'enviando') return over.claimed === false ? [] : [{ id: 'aviso-1' }];
            if (c.table === 'delivery_notices' && has(c, 'gte')) return [];
            if (c.table === 'delivery_notice_settings') return SETTINGS;
            if (c.table === 'logzz_webhooks') return over.hook ?? { auto_update: true };
            if (c.table === 'whatsapp_instances') return over.official === undefined ? OFFICIAL_ROW : over.official;
            if (c.table === 'orders') return { ...ORDER, delivery_date: '2026-12-11', logzz_status: 'Agendado' };
            if (c.table === 'contacts') return over.contact ?? CONTACT;
            if (c.table === 'messages') return over.lastInbound ? { created_at: over.lastInbound } : null;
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

    it('cliente falou nas últimas 24 horas: sai como mensagem normal (grátis)', async () => {
        sendMock.mockResolvedValue({ success: true, messageId: 'MSG1' });
        const calls = world({ lastInbound: '2026-12-10T11:00:00Z' });
        const r = await processDueNotices({ now: NOW, pauseMs: () => 0 });
        expect(r).toMatchObject({ sent: 1, free: 1, paid: 0, skipped: 0, failed: 0 });
        expect(sendMock).toHaveBeenCalledWith(OFFICIAL, '551199998888@s.whatsapp.net', TEXT);
        expect(tplMock).not.toHaveBeenCalled();
        // A janela é olhada só no número oficial, e só nas mensagens da cliente.
        const win = calls.find(c => c.table === 'messages')!;
        expect(isEq(win, 'instance_id', OFFICIAL) && isEq(win, 'from_me', false) && isEq(win, 'contact_id', 'contato-1')).toBe(true);
        expect(saveMock).toHaveBeenCalledWith(expect.objectContaining({
            conversation_id: 'conversa-1', instance_id: OFFICIAL, from_me: true, ai_generated: false, message_id: 'MSG1', content: TEXT,
            payload: { source: 'delivery_notice', kind: 'agendado', via: 'gratis' },
        }));
        expect(final(calls)).toMatchObject({ status: 'enviado', detail: 'Mensagem comum: a cliente falou com você nas últimas 24 horas.' });
    });

    it('conversa fechada: sai pelo modelo aprovado da Meta (pago)', async () => {
        tplMock.mockResolvedValue({ success: true, message_id: 'WAMID1' });
        const calls = world({ lastInbound: '2026-12-08T11:00:00Z' });
        const r = await processDueNotices({ now: NOW, pauseMs: () => 0 });
        expect(r).toMatchObject({ sent: 1, free: 0, paid: 1 });
        expect(sendMock).not.toHaveBeenCalled();
        expect(tplMock).toHaveBeenCalledWith('551199998888@s.whatsapp.net', 'aviso_entrega_agendada', 'pt_BR', [
            { type: 'body', parameters: ['Ana', 'Body Modelador', 'sexta-feira, 11/12', 'R$ 197,00'].map(text => ({ type: 'text', text })) },
        ]);
        expect(saveMock).toHaveBeenCalledWith(expect.objectContaining({ instance_id: OFFICIAL, message_id: 'WAMID1', content: TEXT }));
        expect(final(calls)).toMatchObject({ status: 'enviado', detail: 'Pelo modelo da Meta (pago).' });
    });

    it('a Meta diz que a conversa fechou: tenta o modelo', async () => {
        sendMock.mockResolvedValue({ success: false, error: '(#131047) Re-engagement message' });
        tplMock.mockResolvedValue({ success: true, message_id: 'WAMID2' });
        const calls = world({ lastInbound: '2026-12-10T11:00:00Z' });
        const r = await processDueNotices({ now: NOW, pauseMs: () => 0 });
        expect(r).toMatchObject({ sent: 1, paid: 1 });
        expect(tplMock).toHaveBeenCalledTimes(1);
        expect(final(calls)).toMatchObject({ status: 'enviado' });
    });

    it('conversa fechada e modelo ainda não aprovado: não sai e fica marcado', async () => {
        listMock.mockResolvedValue(metaTemplates({ agendado: 'PENDING' }));
        const calls = world();
        const r = await processDueNotices({ now: NOW, pauseMs: () => 0 });
        expect(r.failed).toBe(1);
        expect(tplMock).not.toHaveBeenCalled();
        expect(final(calls)?.status).toBe('falhou');
        expect(final(calls)?.detail).toContain('ainda não foi aprovada pela Meta');
    });

    it('a Meta não respondeu e a conversa está fechada: o aviso volta para a fila', async () => {
        listMock.mockResolvedValue(null);
        const calls = world();
        const r = await processDueNotices({ now: NOW, pauseMs: () => 0 });
        expect(r).toMatchObject({ sent: 0, failed: 0, waiting: 1 });
        expect(tplMock).not.toHaveBeenCalled();
        expect(final(calls)).toMatchObject({ status: 'pendente', sent_at: null });
    });

    it('a Meta não respondeu, mas a conversa está aberta: sai grátis do mesmo jeito', async () => {
        listMock.mockResolvedValue(null);
        sendMock.mockResolvedValue({ success: true, messageId: 'MSG3' });
        const calls = world({ lastInbound: '2026-12-10T11:00:00Z' });
        const r = await processDueNotices({ now: NOW, pauseMs: () => 0 });
        expect(r).toMatchObject({ sent: 1, free: 1 });
        expect(sendMock).toHaveBeenCalledWith(OFFICIAL, '551199998888@s.whatsapp.net', TEXT);
        expect(final(calls)).toMatchObject({ status: 'enviado' });
    });

    it('cliente pediu para parar: não manda', async () => {
        const calls = world({ contact: { ...CONTACT, ai_tag: 'OPT_OUT' } });
        const r = await processDueNotices({ now: NOW, pauseMs: () => 0 });
        expect(r.skipped).toBe(1);
        expect(sendMock).not.toHaveBeenCalled();
        expect(tplMock).not.toHaveBeenCalled();
        expect(final(calls)).toEqual({ status: 'pulado', detail: 'A cliente pediu para não receber mensagens.' });
    });

    it('"atualizar sozinho" desligado: não manda', async () => {
        const calls = world({ hook: { auto_update: false } });
        await processDueNotices({ now: NOW, pauseMs: () => 0 });
        expect(sendMock).not.toHaveBeenCalled();
        expect(final(calls)).toEqual({ status: 'pulado', detail: 'O "atualizar sozinho" da Logzz está desligado.' });
    });

    it('sem número oficial: não manda (nunca pela Evolution)', async () => {
        const calls = world({ official: null });
        await processDueNotices({ now: NOW, pauseMs: () => 0 });
        expect(sendMock).not.toHaveBeenCalled();
        expect(final(calls)).toEqual({ status: 'pulado', detail: 'Sem número oficial (API da Meta) conectado.' });
        const q = calls.find(c => c.table === 'whatsapp_instances')!;
        expect(isEq(q, 'provider_type', 'META')).toBe(true);
    });

    it('número oficial desconectado: o aviso espera na fila', async () => {
        const calls = world({ official: { ...OFFICIAL_ROW, status: 'disconnected' } });
        const r = await processDueNotices({ now: NOW, pauseMs: () => 0 });
        expect(r.waiting).toBe(1);
        expect(sendMock).not.toHaveBeenCalled();
        expect(final(calls)).toBeUndefined();
    });

    it('falha no envio fica marcada', async () => {
        tplMock.mockResolvedValue({ success: false, error: 'Número inválido' });
        const calls = world();
        const r = await processDueNotices({ now: NOW, pauseMs: () => 0 });
        expect(r.failed).toBe(1);
        expect(saveMock).not.toHaveBeenCalled();
        expect(final(calls)).toEqual({ status: 'falhou', detail: 'Não saiu: Número inválido' });
    });

    it('outra rodada já pegou o aviso: não manda duas vezes', async () => {
        world({ claimed: false });
        await processDueNotices({ now: NOW, pauseMs: () => 0 });
        expect(sendMock).not.toHaveBeenCalled();
        expect(tplMock).not.toHaveBeenCalled();
    });
});

describe('configuração e modelos da Meta', () => {
    const on = { agendado: true, dia_entrega: false, nao_entregue: false };
    const base = (db: { official?: object | null; settings?: object } = {}) => fakeDb(c => {
        if (c.table === 'whatsapp_instances') return db.official === undefined ? OFFICIAL_ROW : db.official;
        if (c.table === 'delivery_notice_settings') return db.settings ?? SETTINGS;
        return null;
    });

    it('desligado pode salvar sem nada', async () => {
        base({ official: null });
        expect(await settingsProblem(USER, settingsFromRow(null))).toBeNull();
    });

    it('ligar pede nome da empresa, número oficial e mensagem aprovada', async () => {
        base({ official: null });
        expect(await settingsProblem(USER, { companyName: '', on, alertOwner: false })).toContain('nome da empresa');
        expect(await settingsProblem(USER, { companyName: 'RG', on, alertOwner: false })).toContain('número oficial');
        base();
        listMock.mockResolvedValue(metaTemplates({ agendado: 'PENDING' }));
        expect(await settingsProblem(USER, { companyName: 'RG', on, alertOwner: false })).toBe('A mensagem "Pedido agendado" ainda não foi aprovada pela Meta. Ligue quando aparecer "Aprovada".');
        listMock.mockResolvedValue(null);
        expect(await settingsProblem(USER, { companyName: 'RG', on, alertOwner: false })).toContain('Não consegui confirmar com a Meta');
        listMock.mockResolvedValue(metaTemplates());
        expect(await settingsProblem(USER, { companyName: 'RG', on, alertOwner: false })).toBeNull();
    });

    it('salva só nome, botões e aviso ao dono', async () => {
        const calls = fakeDb(() => null);
        await saveNoticeSettings(USER, { companyName: ' RG Representações ', on, alertOwner: true });
        const up = calls.find(c => c.table === 'delivery_notice_settings' && has(c, 'upsert'))!;
        expect(arg(up, 'upsert')).toMatchObject({
            user_id: USER, company_name: 'RG Representações', alert_owner: true, send_scheduled: true, send_delivery_day: false, send_not_delivered: false,
        });
    });

    it('pedir aprovação cria só os modelos que faltam, como Utilidade', async () => {
        base();
        listMock.mockResolvedValue(metaTemplates({ agendado: null, nao_entregue: null }));
        createMock.mockResolvedValue({ success: true });
        const r = await requestTemplates(USER);
        expect(r).toEqual({ ok: true, created: ['agendado', 'nao_entregue'] });
        expect(createMock).toHaveBeenCalledTimes(2);
        expect(createMock).toHaveBeenCalledWith('aviso_entrega_agendada', 'UTILITY', 'pt_BR', [{
            type: 'BODY',
            text: templateBody('agendado', 'RG Representações'),
            example: { body_text: [['Maria', 'Body Modelador', 'sexta-feira, 11/12', 'R$ 197,00']] },
        }]);
    });

    it('pedir aprovação sem nome da empresa ou sem resposta da Meta: não cria nada', async () => {
        base({ settings: { ...SETTINGS, company_name: '' } });
        expect((await requestTemplates(USER)).error).toContain('nome da empresa');
        base();
        listMock.mockResolvedValue(null);
        expect((await requestTemplates(USER)).error).toContain('Não consegui falar com a Meta');
        expect(createMock).not.toHaveBeenCalled();
    });

    it('a tela mostra a situação e o texto de exemplo de cada mensagem', async () => {
        fakeDb(c => {
            if (c.table === 'whatsapp_instances') return OFFICIAL_ROW;
            if (c.table === 'delivery_notice_settings') return SETTINGS;
            if (c.table === 'delivery_notices') return [];
            return null;
        });
        listMock.mockResolvedValue(metaTemplates({ agendado: 'PENDING', nao_entregue: null }));
        const o = await noticeOverview(USER);
        expect(o.official).toEqual({ name: 'WhatsApp API Oficial', connected: true });
        expect(o.templates.agendado.state).toBe('em_analise');
        expect(o.templates.dia_entrega.state).toBe('aprovado');
        expect(o.templates.nao_entregue.state).toBe('nao_pedido');
        expect(o.templates.agendado.preview).toContain('Olá, Maria! Aqui é da RG Representações.');
    });
});

describe('testar no meu número', () => {
    const world = (lastInbound: string | null) => fakeDb(c => {
        if (c.table === 'profiles') return { notification_whatsapp: '5598900000000' };
        if (c.table === 'whatsapp_instances') return OFFICIAL_ROW;
        if (c.table === 'delivery_notice_settings') return SETTINGS;
        if (c.table === 'orders') return { product_name: 'Body Modelador', total_price: 197 };
        if (c.table === 'contacts') return [{ id: 'dono', phone: '5598900000000' }];
        if (c.table === 'messages') return lastInbound ? { created_at: lastInbound } : null;
        return null;
    });

    it('você falou com o número oficial há pouco: o teste sai grátis', async () => {
        world(new Date(Date.now() - 3600_000).toISOString());
        sendMock.mockResolvedValue({ success: true, messageId: 'T1' });
        const r = await sendTestNotice('44444444-4444-4444-8444-444444444444', 'dia_entrega');
        expect(r).toEqual({ ok: true, via: 'gratis' });
        const [instanceId, jid, text] = sendMock.mock.calls[0];
        expect(instanceId).toBe(OFFICIAL);
        expect(jid).toBe('5598900000000@s.whatsapp.net');
        expect(text).toContain('Olá, Maria! Aqui é da RG Representações. Hoje é o dia da entrega do seu Body Modelador.');
    });

    it('mensagem ainda não aprovada e conversa fechada: explica como testar', async () => {
        world(null);
        listMock.mockResolvedValue(metaTemplates({ nao_entregue: 'PENDING' }));
        const r = await sendTestNotice('55555555-5555-4555-8555-555555555555', 'nao_entregue');
        expect(r.ok).toBe(false);
        expect(r.error).toContain('A Meta ainda não aprovou esta mensagem');
        expect(sendMock).not.toHaveBeenCalled();
        expect(tplMock).not.toHaveBeenCalled();
    });
});
