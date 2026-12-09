import { describe, it, expect, vi, beforeEach } from 'vitest';

// Banco falso: grava cada consulta e responde o que o teste mandar.
const holder = vi.hoisted(() => ({ client: null as unknown }));
vi.mock('@/lib/supabase-admin', () => ({ getSupabaseAdmin: () => holder.client }));
const aiMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/openai-chat', () => ({ chatCompletion: aiMock }));
vi.mock('@/services/whatsapp/ai', () => ({ AIService: { handleResponseStatus: async () => undefined } }));
const sendMock = vi.hoisted(() => vi.fn(async () => ({ success: true, messageId: 'msg-1' })));
vi.mock('@/services/whatsapp/messages', () => ({ MessageService: { send: sendMock } }));
const ownerMock = vi.hoisted(() => vi.fn(async () => true));
vi.mock('@/services/whatsapp/notifications', () => ({ NotificationService: { sendSaleNotification: ownerMock } }));
vi.mock('@/lib/evolution', () => ({ evolutionApi: { sendPresence: async () => undefined } }));
const pushMock = vi.hoisted(() => vi.fn(async () => 0));
vi.mock('@/services/push/push', () => ({ notifyUser: pushMock }));
vi.mock('./notices', () => ({ getNoticeSettings: vi.fn() }));

import {
    answerAsSupport, describeOrders, needsSupportAnnouncement, parseSupportReply, supportAlertText,
    supportAnnouncement, supportSystemPrompt, type SupportConfig, type SupportOrder, type SupportTurn,
} from './support-ai';

type Op = [string, unknown[]];
interface Call { table: string; ops: Op[] }
const has = (c: Call, op: string) => c.ops.some(([o]) => o === op);
const arg = (c: Call, op: string) => c.ops.find(([o]) => o === op)![1][0];
const selects = (c: Call, cols: string) => c.ops.some(([o, a]) => o === 'select' && a[0] === cols);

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

const SUPPORT = 'suporte-1';
const CFG: SupportConfig = { instanceId: SUPPORT, companyName: 'RG Representações', supportPhone: '5511912345678', salesPhone: '5511987654321', anyOn: true };
const ORDER: SupportOrder = {
    status: 'lancado', product_name: 'Body Modelador', variation: 'M — Preto', quantity: 1, total_price: 197,
    delivery_date: '2026-12-11', logzz_status: 'Agendado', created_at: '2026-12-08T15:00:00Z',
};

describe('balão do número de suporte na confirmação do pedido', () => {
    it('só sai com aviso ligado, número preenchido e fora do próprio suporte', () => {
        expect(supportAnnouncement(null, 'meta-1')).toBeNull();
        expect(supportAnnouncement({ ...CFG, anyOn: false }, 'meta-1')).toBeNull();
        expect(supportAnnouncement({ ...CFG, supportPhone: null }, 'meta-1')).toBeNull();
        expect(supportAnnouncement(CFG, SUPPORT)).toBeNull();
        expect(supportAnnouncement(CFG, 'meta-1')).toBe('📦 As novidades da sua entrega vão chegar pelo nosso suporte, *RG Representações*: (11) 91234-5678. Salva o contato pra não perder nenhum aviso! 😉');
    });

    it('vai junto com a resposta que confirma o pedido, uma vez só', () => {
        const line = supportAnnouncement(CFG, 'meta-1')!;
        expect(needsSupportAnnouncement('Prontinho, Maria! Seu pedido está confirmado ✅', [])).toBe(true);
        expect(needsSupportAnnouncement('O tamanho M veste do 38 ao 40.', [])).toBe(false);
        expect(needsSupportAnnouncement('Seu pedido já está confirmado, viu?', [{ role: 'assistant', content: line }])).toBe(false);
        expect(needsSupportAnnouncement('Seu pedido já está confirmado, viu?', [{ role: 'user', content: 'oi' }, { role: 'assistant', content: null }])).toBe(true);
    });
});

describe('o que a IA do suporte sabe e faz', () => {
    it('descreve o pedido com produto, valor, data e situação', () => {
        const text = describeOrders([ORDER]);
        expect(text).toContain('Body Modelador — M — Preto');
        expect(text).toContain('valor R$ 197,00, pago na entrega');
        expect(text).toContain('pedido enviado para a entrega (transportadora: Agendado)');
        expect(text).toMatch(/entrega marcada para sexta.*11\/12/);
        expect(describeOrders([])).toBe('Nenhum pedido encontrado no sistema para este WhatsApp.');
        expect(describeOrders([{ ...ORDER, delivery_date: null, quantity: 2 }])).toContain('(2 unidades)');
    });

    it('apresenta-se como suporte e passa o WhatsApp de vendas', () => {
        const prompt = supportSystemPrompt({ companyName: 'RG Representações', salesPhone: '5511987654321', ordersText: 'PEDIDOS', clientName: 'Maria', dateTime: 'AGORA' });
        expect(prompt).toContain('SUPORTE da RG Representações');
        expect(prompt).toContain('o WhatsApp de vendas: (11) 98765-4321');
        expect(prompt).toContain('Não venda, não passe preço e não feche pedido por aqui.');
        expect(prompt).toContain('Primeiro nome da cliente: Maria.');
        expect(supportSystemPrompt({ companyName: '', salesPhone: null, ordersText: '', clientName: '', dateTime: '' })).toContain('o mesmo WhatsApp onde ela fez o pedido');
    });

    it('tira os marcadores e entende o que fazer', () => {
        expect(parseSupportReply('Anotado, Maria! A equipe vai remarcar para sexta e confirmar por aqui. [AVISAR_DONO: remarcar para sexta]'))
            .toEqual({ text: 'Anotado, Maria! A equipe vai remarcar para sexta e confirmar por aqui.', alert: 'remarcar para sexta', handoff: null });
        expect(parseSupportReply('Vou chamar uma pessoa da equipe. 🙏\n\n[chamar pessoa: quer cancelar]'))
            .toEqual({ text: 'Vou chamar uma pessoa da equipe. 🙏', alert: null, handoff: 'quer cancelar' });
        expect(parseSupportReply('Por nada! 😊')).toEqual({ text: 'Por nada! 😊', alert: null, handoff: null });
    });

    it('monta o alerta do dono', () => {
        const alert = supportAlertText({ handoff: false, reason: 'remarcar para sexta', name: 'Maria', phone: '5511900000000', message: 'pode ser sexta', order: ORDER });
        expect(alert).toContain('📅 *Suporte: pedido da cliente*');
        expect(alert).toContain('📝 *O que foi:* remarcar para sexta');
        expect(alert).toContain('📦 *Pedido:* Body Modelador — R$ 197,00 · entrega 11/12');
        const human = supportAlertText({ handoff: true, reason: 'quer cancelar', name: null, phone: '5511900000000', message: 'quero cancelar', order: null });
        expect(human).toContain('🙋 *Suporte: a cliente precisa de uma pessoa*');
        expect(human).toContain('A IA foi pausada nesta conversa.');
        expect(human).not.toContain('📦');
    });
});

describe('resposta no número de suporte', () => {
    const turn = (over: Partial<SupportTurn> = {}): SupportTurn => ({
        profile: { id: 'dono-1', openai_api_key: 'chave-teste', notification_whatsapp: '5511900000001' },
        instanceId: SUPPORT,
        contact: { id: 'contato-1', ai_tag: 'COMPRADOR', name: 'maria souza' },
        conversationId: 'conversa-1',
        remoteJid: '5511900000002@s.whatsapp.net',
        phone: '5511900000002',
        textMessage: 'pode ser sexta?',
        messageKeyId: 'chave-msg',
        alertChannel: { id: SUPPORT, user_id: 'dono-1', instance_name: 'suporte', provider_type: 'EVOLUTION' },
        correlationId: 'teste',
        config: CFG,
        pauseMs: 0,
        ...over,
    });
    const aiSays = (content: string) => aiMock.mockResolvedValueOnce({ ok: true, json: async () => ({ choices: [{ message: { content } }] }) });
    const db = (opts: { lock?: boolean; recentAlert?: string } = {}) => fakeDb(c => {
        if (c.table === 'contacts' && has(c, 'update') && selects(c, 'id')) return opts.lock === false ? null : { id: 'contato-1' };
        if (c.table === 'contacts' && selects(c, 'last_message_id')) return { last_message_id: 'HANDLED_chave-msg' };
        if (c.table === 'messages' && selects(c, 'content, from_me')) return [{ content: 'Vai ter alguém para receber?', from_me: true }];
        if (c.table === 'messages' && selects(c, 'payload')) return opts.recentAlert ? [{ payload: { source: 'support_ai', alert: opts.recentAlert } }] : [];
        if (c.table === 'orders') return [ORDER];
        return null;
    });

    beforeEach(() => {
        aiMock.mockReset();
        sendMock.mockClear();
        ownerMock.mockClear();
        pushMock.mockClear();
    });

    it('remarcação: responde pelo suporte, guarda a mensagem e avisa o dono', async () => {
        const calls = db();
        aiSays('Anotado, Maria! A equipe vai remarcar para sexta e confirmar por aqui. [AVISAR_DONO: remarcar para sexta]');
        await answerAsSupport(turn());

        const system = (aiMock.mock.calls[0][1] as { messages: { role: string; content: string }[] }).messages[0].content;
        expect(system).toContain('Body Modelador — M — Preto');
        expect(system).toContain('(11) 98765-4321');
        const history = calls.find(c => c.table === 'messages' && selects(c, 'content, from_me'))!;
        expect(history.ops).toContainEqual(['eq', ['instance_id', SUPPORT]]);

        expect(sendMock).toHaveBeenCalledWith(SUPPORT, '5511900000002@s.whatsapp.net', 'Anotado, Maria! A equipe vai remarcar para sexta e confirmar por aqui.');
        const saved = calls.find(c => c.table === 'messages' && has(c, 'insert'))!;
        expect(arg(saved, 'insert')).toMatchObject({ instance_id: SUPPORT, from_me: true, ai_generated: true, status: 'sent', payload: { source: 'support_ai', alert: 'remarcar para sexta' } });
        expect(ownerMock).toHaveBeenCalledTimes(1);
        expect((ownerMock.mock.calls[0] as unknown[])[1]).toContain('remarcar para sexta');
        expect(calls.some(c => c.table === 'contacts' && has(c, 'update') && (arg(c, 'update') as Record<string, unknown>).ai_tag === 'HUMANO')).toBe(false);
    });

    it('cancelamento: chama uma pessoa e pausa a IA', async () => {
        const calls = db();
        aiSays('Entendi, Maria. Vou chamar uma pessoa da equipe para cuidar disso. [CHAMAR_PESSOA: quer cancelar]');
        await answerAsSupport(turn({ textMessage: 'quero cancelar' }));
        const tag = calls.find(c => c.table === 'contacts' && has(c, 'update') && (arg(c, 'update') as Record<string, unknown>).ai_tag === 'HUMANO');
        expect(tag).toBeTruthy();
        expect(ownerMock).toHaveBeenCalledTimes(1);
        expect((ownerMock.mock.calls[0] as unknown[])[1]).toContain('🙋 *Suporte: a cliente precisa de uma pessoa*');
        expect(pushMock).toHaveBeenCalledTimes(1);
    });

    it('o mesmo aviso nas últimas 2 horas não vai de novo para o dono', async () => {
        db({ recentAlert: 'Remarcar para sexta' });
        aiSays('Combinado! [AVISAR_DONO: remarcar para sexta]');
        await answerAsSupport(turn());
        expect(sendMock).toHaveBeenCalledTimes(1);
        expect(ownerMock).not.toHaveBeenCalled();
    });

    it('chegou mensagem mais nova: não responde esta', async () => {
        db({ lock: false });
        await answerAsSupport(turn());
        expect(aiMock).not.toHaveBeenCalled();
        expect(sendMock).not.toHaveBeenCalled();
    });

    it('conversa com uma pessoa ou cliente que pediu para parar: fica quieta', async () => {
        db();
        await answerAsSupport(turn({ contact: { id: 'contato-1', ai_tag: 'HUMANO', name: null } }));
        await answerAsSupport(turn({ contact: { id: 'contato-1', ai_tag: 'OPT_OUT', name: null } }));
        expect(aiMock).not.toHaveBeenCalled();
        expect(sendMock).not.toHaveBeenCalled();
    });

    it('"pedido fechado" continua sendo atendido (o suporte não vende)', async () => {
        db();
        aiSays('Por nada, Maria! 😊');
        await answerAsSupport(turn({ contact: { id: 'contato-1', ai_tag: 'PEDIDO_FECHADO', name: 'Maria' } }));
        expect(sendMock).toHaveBeenCalledWith(SUPPORT, '5511900000002@s.whatsapp.net', 'Por nada, Maria! 😊');
        expect(ownerMock).not.toHaveBeenCalled();
    });
});
