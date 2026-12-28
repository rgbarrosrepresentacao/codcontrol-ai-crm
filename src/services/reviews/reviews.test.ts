import { describe, it, expect, vi, beforeEach } from 'vitest';

// Banco falso: grava cada consulta e responde o que o teste mandar. Nada sai para ninguém.
const holder = vi.hoisted(() => ({ client: null as unknown }));
vi.mock('@/lib/supabase-admin', () => ({ getSupabaseAdmin: () => holder.client }));
const sendMock = vi.hoisted(() => vi.fn());
const saveMock = vi.hoisted(() => vi.fn());
vi.mock('@/services/whatsapp/messages', () => ({ MessageService: { send: sendMock, save: saveMock } }));
vi.mock('@/services/whatsapp/notifications', () => ({ NotificationService: { sendSaleNotification: vi.fn() } }));
vi.mock('@/services/whatsapp/logistics', () => ({ ContactService: { upsert: vi.fn() } }));
const listMock = vi.hoisted(() => vi.fn());
const tplMock = vi.hoisted(() => vi.fn());
vi.mock('@/services/whatsapp/MetaProvider', () => ({
    MetaProvider: class { listTemplates = listMock; sendTemplate = tplMock; createTemplate = vi.fn(); },
}));

import { enqueueReviewRequests, processDueReviewRequests, reviewJid, sendReviewRequestNow } from './reviews';
import { isGoogleReviewLink, reviewBody, reviewParams, REVIEW_TEMPLATE } from './review-text';
import { deliveryFollowUpBlock } from '@/services/delivery/guards';
import { phoneHash } from '@/services/lgpd/do-not-contact';

type Op = [string, unknown[]];
interface Call { table: string; ops: Op[] }
const has = (c: Call, op: string) => c.ops.some(([o]) => o === op);
const arg = (c: Call, op: string, n = 0) => c.ops.find(([o]) => o === op)![1][n];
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
const LINK = 'https://g.page/r/abc123/review';
// 10/12/2026, 10h em São Paulo.
const NOW = new Date('2026-12-10T13:00:00Z');
const SETTINGS = { user_id: USER, enabled: true, enabled_at: '2026-12-01T00:00:00Z', delay_days: 3, company_name: 'Doces da Ana', review_link: LINK };
const OFFICIAL_ROW = {
    id: OFFICIAL, instance_name: 'oficial', display_name: 'WhatsApp API Oficial', status: 'connected',
    meta_config: { phone_number_id: '1', waba_id: '2' }, meta_access_token_encrypted: 'cifrado',
};
const CONTACT = { id: 'contato-1', whatsapp_id: '551187654320@s.whatsapp.net', ai_tag: 'COMPRADOR', name: 'maria lima', phone: '551187654320' };
const ORDER = { id: 'pedido-1', status: 'entregue', contact_id: 'contato-1', customer_name: 'maria lima', customer_phone: '5511987654320', product_name: 'Bolo de Cenoura' };
const DUE = { id: 'pedido-avaliacao-1', user_id: USER, order_id: 'pedido-1', scheduled_for: '2026-12-10T12:55:00Z' };
const approved = [{ name: REVIEW_TEMPLATE, status: 'APPROVED', category: 'UTILITY', language: 'pt_BR', body: reviewBody('Doces da Ana') }];

beforeEach(() => {
    sendMock.mockReset();
    saveMock.mockReset();
    listMock.mockReset();
    listMock.mockResolvedValue(approved);
    tplMock.mockReset();
    tplMock.mockResolvedValue({ success: true, message_id: 'wamid.1', wa_id: '551187654320' });
});

describe('link e texto do pedido de avaliação', () => {
    it('só aceita link do Google com https', () => {
        for (const ok of [LINK, 'https://search.google.com/local/writereview?placeid=x', 'https://www.google.com.br/maps/place/x', 'https://maps.app.goo.gl/abc']) {
            expect(isGoogleReviewLink(ok)).toBe(true);
        }
        for (const bad of ['', 'g.page/r/abc', 'http://g.page/r/abc', 'https://google.com.site-falso.com/x', 'https://notgoogle.com/x', 'https://bit.ly/abc', 'https://user@google.com/x']) {
            expect(isGoogleReviewLink(bad)).toBe(false);
        }
    });
    it('dados nunca vazios e o texto não oferece nada em troca', () => {
        expect(reviewParams({ nome: 'maria lima', produto: null, link: LINK })).toEqual(['Maria', 'o nosso atendimento', LINK]);
        expect(reviewBody('Doces da Ana')).not.toMatch(/desconto|brinde|cupom|estrelas|presente/i);
    });
    it('número de WhatsApp: usa o do chat, ou o telefone; código interno não vira telefone', () => {
        expect(reviewJid('551187654320@s.whatsapp.net', null)).toBe('551187654320@s.whatsapp.net');
        expect(reviewJid('123456@instagram', '11987654320')).toBe('5511987654320@s.whatsapp.net');
        expect(reviewJid('167890123456789@lid', '167890123456789')).toBeNull();
    });
});

describe('fila do pedido de avaliação', () => {
    it('só entra o que concluiu depois de ligar, para X dias depois e em horário de envio', async () => {
        const calls = fakeDb(c => {
            if (c.table === 'review_settings') return [{ ...SETTINGS, enabled_at: '2026-12-09T00:00:00Z' }];
            if (c.table === 'orders') return [
                { id: 'a', contact_id: 'contato-1', concluded_at: '2026-12-10T12:00:00Z' },
                { id: 'b', contact_id: null, concluded_at: '2026-12-10T01:00:00Z' },
            ];
            return null;
        });
        await enqueueReviewRequests(NOW);
        const query = calls.find(c => c.table === 'orders')!;
        expect(arg(query, 'gte', 1)).toBe('2026-12-09T00:00:00.000Z');
        const up = calls.find(c => c.table === 'review_requests' && has(c, 'upsert'))!;
        expect((arg(up, 'upsert') as { scheduled_for: string }[]).map(r => r.scheduled_for))
            .toEqual(['2026-12-13T12:00:00.000Z', '2026-12-13T11:00:00.000Z']);
        expect(arg(up, 'upsert', 1)).toEqual({ onConflict: 'order_id', ignoreDuplicates: true });
    });
});

interface World { order?: object; contact?: object | null; lastInbound?: string | null; optOut?: boolean; asked?: string | null; settings?: object }
function world(over: World = {}) {
    return fakeDb(c => {
        if (c.table === 'review_settings' && has(c, 'maybeSingle')) return { ...SETTINGS, ...over.settings };
        if (c.table === 'review_settings') return [];
        if (c.table === 'review_requests' && has(c, 'select') && has(c, 'lte')) return [DUE];
        if (c.table === 'review_requests' && has(c, 'update') && (arg(c, 'update') as { status?: string }).status === 'enviando') return [{ id: DUE.id }];
        if (c.table === 'review_requests' && has(c, 'gte')) return over.asked ? [{ sent_at: over.asked }] : [];
        if (c.table === 'whatsapp_instances') return OFFICIAL_ROW;
        if (c.table === 'orders' && has(c, 'in')) return { product_name: 'Bolo de Cenoura' };
        if (c.table === 'orders') return { ...ORDER, ...over.order };
        if (c.table === 'contacts' && has(c, 'ilike')) return [];
        if (c.table === 'contacts') return over.contact === undefined ? CONTACT : over.contact;
        if (c.table === 'do_not_contact') return over.optOut ? [{ phone_hash: phoneHash(USER, CONTACT.phone) }] : [];
        if (c.table === 'messages') return over.lastInbound ? { created_at: over.lastInbound } : null;
        if (c.table === 'conversations') return { id: 'conversa-1' };
        return null;
    });
}
const final = (calls: Call[]) => calls.filter(c => c.table === 'review_requests' && has(c, 'update') && isEq(c, 'id', DUE.id))
    .map(c => arg(c, 'update') as { status: string; detail?: string }).filter(u => u.status !== 'enviando').pop();
const run = () => processDueReviewRequests({ now: NOW, pauseMs: () => 0 });

describe('envio automático', () => {
    it('manda pelo modelo aprovado e grava na conversa', async () => {
        const calls = world();
        expect(await run()).toMatchObject({ sent: 1, paid: 1 });
        expect(tplMock).toHaveBeenCalledWith(CONTACT.whatsapp_id, REVIEW_TEMPLATE, 'pt_BR', [{ type: 'body', parameters: ['Maria', 'Bolo de Cenoura', LINK].map(text => ({ type: 'text', text })) }]);
        expect(saveMock).toHaveBeenCalledWith(expect.objectContaining({ contact_id: 'contato-1', ai_generated: true, content: expect.stringContaining(LINK), payload: { source: 'review_request', via: 'modelo' } }));
        expect(final(calls)).toMatchObject({ status: 'enviado' });
    });
    it('não manda se o pedido voltou atrás, sem conversa, pediu para sair, está com a equipe ou já pediram', async () => {
        for (const [over, reason] of [
            [{ order: { status: 'frustrado' } }, 'não está mais'],
            [{ order: { contact_id: null, customer_phone: '5521999998888' } }, 'nunca conversou'],
            [{ contact: { ...CONTACT, ai_tag: 'OPT_OUT' } }, 'não receber'],
            [{ optOut: true }, 'não receber'],
            [{ contact: { ...CONTACT, ai_tag: 'HUMANO' } }, 'equipe'],
            [{ asked: '2026-11-20T13:00:00Z' }, 'há pouco'],
        ] as const) {
            const calls = world(over);
            expect((await run()).skipped).toBe(1);
            expect(final(calls)?.detail).toContain(reason);
        }
        expect(tplMock).not.toHaveBeenCalled();
        expect(sendMock).not.toHaveBeenCalled();
    });
    it('mensagem ainda em análise na Meta: espera na fila', async () => {
        listMock.mockResolvedValue([{ ...approved[0], status: 'PENDING' }]);
        const calls = world();
        expect(await run()).toMatchObject({ sent: 0, waiting: 1 });
        expect(final(calls)).toMatchObject({ status: 'pendente' });
    });
    it('fora do horário não faz nada', async () => {
        const calls = world();
        expect((await processDueReviewRequests({ now: new Date('2026-12-10T02:00:00Z') })).note).toContain('Fora do horário');
        expect(calls).toHaveLength(0);
    });
});

describe('botão na conversa', () => {
    it('falou nas últimas 24 h: sai grátis, cita o produto e entra no histórico', async () => {
        sendMock.mockResolvedValue({ success: true, messageId: 'MSG1' });
        const calls = world({ lastInbound: '2026-12-10T12:00:00Z' });
        expect(await sendReviewRequestNow(USER, CONTACT.id, 'Joana', NOW)).toEqual({ ok: true, via: 'gratis' });
        expect(sendMock).toHaveBeenCalledWith(OFFICIAL, CONTACT.whatsapp_id, expect.stringContaining('Bolo de Cenoura'));
        expect(saveMock).toHaveBeenCalledWith(expect.objectContaining({ payload: { source: 'review_request', via: 'gratis', manual: true, sender_name: 'Joana' } }));
        const row = calls.find(c => c.table === 'review_requests' && has(c, 'insert'))!;
        expect(arg(row, 'insert')).toMatchObject({ user_id: USER, contact_id: CONTACT.id, status: 'enviado' });
    });
    it('sem configuração, quem pediu para sair ou já recebeu: não manda', async () => {
        world({ settings: { review_link: null } });
        expect(await sendReviewRequestNow(USER, CONTACT.id, undefined, NOW)).toMatchObject({ ok: false, error: expect.stringContaining('configure') });
        world({ optOut: true });
        expect(await sendReviewRequestNow(USER, CONTACT.id, undefined, NOW)).toMatchObject({ ok: false, error: expect.stringContaining('não receber') });
        world({ asked: '2026-11-20T13:00:00Z' });
        expect(await sendReviewRequestNow(USER, CONTACT.id, undefined, NOW)).toMatchObject({ ok: false, error: expect.stringContaining('20/11') });
        expect(tplMock).not.toHaveBeenCalled();
        expect(sendMock).not.toHaveBeenCalled();
    });
});

describe('lembrete de venda', () => {
    it('não sai logo depois de um pedido de avaliação', async () => {
        fakeDb(c => (c.table === 'review_requests' ? [{ id: 'x' }] : []));
        const block = await deliveryFollowUpBlock(holder.client as Parameters<typeof deliveryFollowUpBlock>[0], { contactId: CONTACT.id, lastInboundAt: null });
        expect(block).toContain('avaliação');
    });
});
