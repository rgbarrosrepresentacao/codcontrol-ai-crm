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
const createTplMock = vi.hoisted(() => vi.fn());
vi.mock('@/services/whatsapp/MetaProvider', () => ({
    MetaProvider: class { listTemplates = listMock; sendTemplate = tplMock; createTemplate = createTplMock; },
}));

import { createBroadcast, createBroadcastTemplate, processDueBroadcasts } from './broadcast';
import { BROADCAST_FOOTER, fillBroadcast, metaErrorAction, templateProblem, textProblem, toMetaBody } from './broadcast-text';
import { selectAudience, type AudienceRow } from './broadcast-audience';
import { DEFAULT_STAGES } from '@/lib/crm-stages';
import { deliveryFollowUpBlock } from '@/services/delivery/guards';
import { phoneHash } from '@/services/lgpd/do-not-contact';

type Op = [string, unknown[]];
interface Call { table: string; ops: Op[] }
const has = (c: Call, op: string) => c.ops.some(([o]) => o === op);
const arg = (c: Call, op: string, n = 0) => c.ops.find(([o]) => o === op)![1][n];
const isEq = (c: Call, col: string, val: unknown) => c.ops.some(([o, a]) => o === 'eq' && a[0] === col && a[1] === val);

/** `respond` devolve { data?, count?, error? } para cada consulta (ou nada). */
function fakeDb(respond: (call: Call) => { data?: unknown; count?: number; error?: { message: string } } | undefined): Call[] {
    const calls: Call[] = [];
    const chain = (call: Call) => {
        calls.push(call);
        const builder: Record<string, unknown> = new Proxy({}, {
            get(_t, prop) {
                if (prop === 'then') {
                    return (res: (v: unknown) => unknown) => {
                        const r = respond(call) || {};
                        return Promise.resolve({ data: r.data ?? null, count: r.count ?? null, error: r.error ?? null }).then(res);
                    };
                }
                return (...args: unknown[]) => { call.ops.push([String(prop), args]); return builder; };
            },
        });
        return builder;
    };
    holder.client = {
        from: (table: string) => chain({ table, ops: [] }),
        rpc: (name: string, params: unknown) => chain({ table: `rpc:${name}`, ops: [['rpc', [params]]] }),
    };
    return calls;
}

const USER = '11111111-1111-4111-8111-111111111111';
const OFFICIAL = '33333333-3333-4333-8333-333333333333';
// 10/12/2026, 10h em São Paulo.
const NOW = new Date('2026-12-10T13:00:00Z');
const OFFICIAL_ROW = {
    id: OFFICIAL, instance_name: 'oficial', display_name: 'WhatsApp API Oficial', status: 'connected',
    meta_config: { phone_number_id: '1', waba_id: '2' }, meta_access_token_encrypted: 'cifrado',
};
const APPROVED = [{
    name: 'oferta_20261209_abcd', status: 'APPROVED', category: 'MARKETING', language: 'pt_BR',
    body: 'Oi {{1}}! Chegou novidade na loja.',
    components: [{ type: 'BODY', text: 'Oi {{1}}! Chegou novidade na loja.' }, { type: 'FOOTER', text: BROADCAST_FOOTER }],
}];
const BROADCAST = { id: 'disparo-1', user_id: USER, template_name: 'oferta_20261209_abcd', template_language: 'pt_BR' };
const CONTACT = { id: 'contato-1', whatsapp_id: '551187654320@s.whatsapp.net', phone: '551187654320', name: 'maria lima', push_name: null, ai_tag: 'COMPRADOR' };

beforeEach(() => {
    sendMock.mockReset();
    saveMock.mockReset();
    listMock.mockReset();
    listMock.mockResolvedValue(APPROVED);
    createTplMock.mockReset();
    createTplMock.mockResolvedValue({ success: true });
    tplMock.mockReset();
    tplMock.mockResolvedValue({ success: true, message_id: 'wamid.1' });
});

describe('texto e modelo da mensagem', () => {
    it('explica o que a Meta recusaria', () => {
        expect(textProblem('curta')).toContain('pelo menos');
        expect(textProblem('{{nome}}, chegou novidade na loja hoje')).toContain('começo nem no fim');
        expect(textProblem('Chegou novidade na loja para você, {{nome}}!')).toContain('começo nem no fim');
        expect(textProblem('Oi {{nome}}, {{nome}}, chegou novidade na loja')).toContain('só uma vez');
        expect(textProblem('Oi {{primeiro}}, chegou novidade na loja hoje')).toContain('só dá para usar {{nome}}');
        expect(textProblem('Oi {{ Nome }}, chegou novidade na loja. Quer ver?')).toBeNull();
    });
    it('troca o nome pelo campo da Meta e mostra como a pessoa vê', () => {
        expect(toMetaBody('Oi {{nome}},\n\n\n\nchegou   novidade!')).toEqual({ body: 'Oi {{1}},\n\nchegou novidade!', hasName: true });
        expect(fillBroadcast('Oi {{1}}!', 'maria lima', 'Rodapé')).toBe('Oi Maria!\n\nRodapé');
        expect(fillBroadcast('Oi {{1}}!', '5511999990000')).toBe('Oi cliente!');
    });
    it('só aceita modelos que o CRM sabe preencher', () => {
        expect(templateProblem('Oi {{1}}!', APPROVED[0].components)).toBeNull();
        expect(templateProblem('Oi {{1}}, use {{2}}', [])).toContain('campos');
        expect(templateProblem('Promo', [{ type: 'HEADER', format: 'IMAGE' }])).toContain('foto');
        expect(templateProblem('Promo', [{ type: 'BUTTONS', buttons: [{ type: 'URL', url: 'https://x.com/{{1}}' }] }])).toContain('botão');
    });
    it('cria a mensagem como propaganda, com o rodapé de sair', async () => {
        fakeDb(c => (c.table === 'whatsapp_instances' ? { data: OFFICIAL_ROW } : undefined));
        const r = await createBroadcastTemplate(USER, 'Oi {{nome}}, chegou novidade na loja. Quer ver?');
        expect(r.ok).toBe(true);
        const [name, category, language, parts] = createTplMock.mock.calls[0];
        expect(name).toMatch(/^oferta_\d{8}_[a-z0-9]{4}$/);
        expect([category, language]).toEqual(['MARKETING', 'pt_BR']);
        expect(parts).toEqual([
            { type: 'BODY', text: 'Oi {{1}}, chegou novidade na loja. Quer ver?', example: { body_text: [['Maria']] } },
            { type: 'FOOTER', text: BROADCAST_FOOTER },
        ]);
    });
    it('erros da Meta: pula, para ou tenta depois', () => {
        expect(metaErrorAction(131049, 'x').action).toBe('skip');
        expect(metaErrorAction(131042, 'x').action).toBe('pause');
        expect(metaErrorAction(132015, 'x').action).toBe('pause');
        expect(metaErrorAction(130429, 'x').action).toBe('retry');
        expect(metaErrorAction(999, 'algo').action).toBe('fail');
    });
});

describe('quem recebe', () => {
    const row = (id: string, extra: Partial<AudienceRow> = {}): AudienceRow => ({
        contact_id: id, whatsapp_id: `5511900000${id}@s.whatsapp.net`, phone: `5511900000${id}`, name: 'x', ai_tag: null, crm_stage: null,
        last_inbound: '2026-12-09T12:00:00Z', bought: false, open_order: false, last_broadcast: null, ...extra,
    });
    const rows = [
        row('01'), row('02', { ai_tag: 'OPT_OUT' }), row('03', { ai_tag: 'HUMANO' }), row('04', { open_order: true }),
        row('05', { last_broadcast: '2026-12-08T12:00:00Z' }), row('06', { whatsapp_id: '1784@instagram' }),
        row('07', { bought: true }), row('08', { last_inbound: '2026-09-01T12:00:00Z' }), row('09'),
    ];
    it('tira quem saiu, está em atendimento, com pedido aberto, recebeu há pouco ou não tem WhatsApp', () => {
        const r = selectAudience(rows, { who: 'todos', stage: null, days: 90 }, DEFAULT_STAGES, new Set(['551190000009']), NOW);
        expect(r.ids.sort()).toEqual(['01', '07']);
        expect(r.excluded).toEqual({ saiu: 2, atendimento: 1, pedido: 1, recente: 1, semNumero: 1 });
    });
    it('junta dois cadastros da mesma pessoa (com e sem o 9)', () => {
        const same = (id: string, phone: string, extra: Partial<AudienceRow> = {}) => row(id, { phone, whatsapp_id: `${phone}@s.whatsapp.net`, ...extra });
        const pick = (list: AudienceRow[]) => selectAudience(list, { who: 'todos', stage: null, days: 0 }, DEFAULT_STAGES, new Set(), NOW);
        expect(pick([same('a', '5511987654320'), same('b', '551187654320', { last_inbound: '2026-12-01T12:00:00Z' })]).ids).toEqual(['a']);
        const out = pick([same('a', '5511987654320'), same('b', '551187654320', { ai_tag: 'OPT_OUT' })]);
        expect(out.ids).toEqual([]);
        expect(out.excluded.saiu).toBe(1);
        expect(pick([same('a', '5511987654320'), same('b', '551187654320', { last_broadcast: '2026-12-09T12:00:00Z' })]).excluded.recente).toBe(1);
    });
    it('filtra quem comprou, quem não comprou, a etapa e o período', () => {
        const pick = (who: 'compraram' | 'nao_compraram' | 'etapa', stage: string | null = null, days = 0) =>
            selectAudience(rows, { who, stage, days }, DEFAULT_STAGES, new Set(), NOW).ids.sort();
        expect(pick('compraram')).toEqual(['07']);
        expect(pick('nao_compraram')).toEqual(['01', '08', '09']);
        expect(pick('etapa', 'NOVO')).toEqual(['01', '07', '08', '09']);
    });
});

describe('envio', () => {
    /** Um disparo em andamento com um contato pendente. */
    const world = (o: { contact?: unknown; dnc?: unknown[]; sentToday?: number; template?: unknown[] } = {}) => {
        if (o.template) listMock.mockResolvedValue(o.template);
        let pending = 1;
        return fakeDb(c => {
            if (c.table === 'broadcasts' && has(c, 'select') && isEq(c, 'status', 'enviando')) return { data: [BROADCAST] };
            if (c.table === 'profiles') return { data: { id: USER, is_admin: true } };
            if (c.table === 'whatsapp_instances') return { data: OFFICIAL_ROW };
            if (c.table === 'do_not_contact') return { data: o.dnc || [] };
            if (c.table === 'contacts') return { data: o.contact ?? CONTACT };
            if (c.table === 'conversations') return { data: { id: 'conversa-1' } };
            if (c.table === 'broadcast_recipients') {
                if (has(c, 'update')) {
                    const status = (arg(c, 'update') as { status: string }).status;
                    if (status === 'enviando') return { data: [{ id: 'r1' }] };
                    if (status !== 'falhou' || isEq(c, 'id', 'r1')) pending = status === 'pendente' ? 1 : 0;
                    return {};
                }
                if (has(c, 'select') && arg(c, 'select', 1)) {
                    if (isEq(c, 'user_id', USER)) return { count: o.sentToday || 0 };
                    const statuses = c.ops.find(([name]) => name === 'in')?.[1][1] as string[];
                    return { count: statuses.includes('pendente') ? pending : 0 };
                }
                if (has(c, 'select') && isEq(c, 'broadcast_id', 'disparo-1')) return { data: pending ? [{ id: 'r1', contact_id: 'contato-1' }] : [] };
                return { data: [] };
            }
        });
    };
    const updates = (calls: Call[], table: string) => calls.filter(c => c.table === table && has(c, 'update')).map(c => arg(c, 'update') as Record<string, unknown>);

    it('manda o modelo com o nome, grava na conversa e termina', async () => {
        const calls = world();
        const r = await processDueBroadcasts({ now: NOW, pauseMs: () => 0 });
        expect(r).toMatchObject({ sent: 1, failed: 0, skipped: 0, paused: 0 });
        expect(tplMock).toHaveBeenCalledWith('551187654320@s.whatsapp.net', 'oferta_20261209_abcd', 'pt_BR',
            [{ type: 'body', parameters: [{ type: 'text', text: 'Maria' }] }]);
        expect(saveMock).toHaveBeenCalledWith(expect.objectContaining({
            content: `Oi Maria! Chegou novidade na loja.\n\n${BROADCAST_FOOTER}`, ai_generated: true,
            payload: { source: 'broadcast', broadcast_id: 'disparo-1' },
        }));
        const log = calls.find(c => c.table === 'meta_message_logs')!;
        expect(arg(log, 'insert')).toMatchObject({ recipient_phone: '•••• 4320', category: 'marketing' });
        expect(updates(calls, 'broadcasts').some(u => u.status === 'concluido')).toBe(true);
    });

    it('não manda para quem pediu para sair', async () => {
        const calls = world({ dnc: [{ phone_hash: phoneHash(USER, '551187654320') }] });
        const r = await processDueBroadcasts({ now: NOW, pauseMs: () => 0 });
        expect(tplMock).not.toHaveBeenCalled();
        expect(r.skipped).toBe(1);
        expect(updates(calls, 'broadcast_recipients')).toContainEqual(expect.objectContaining({ status: 'pulado' }));
    });

    it('respeita o limite do dia', async () => {
        world({ sentToday: 200 });
        const r = await processDueBroadcasts({ now: NOW, pauseMs: () => 0 });
        expect(r.sent).toBe(0);
        expect(tplMock).not.toHaveBeenCalled();
    });

    it('problema de pagamento na Meta: pausa e devolve a pessoa para a fila', async () => {
        tplMock.mockResolvedValue({ success: false, error: 'x', code: 131042 });
        const calls = world();
        const r = await processDueBroadcasts({ now: NOW, pauseMs: () => 0 });
        expect(r).toMatchObject({ sent: 0, paused: 1 });
        expect(updates(calls, 'broadcast_recipients')).toContainEqual(expect.objectContaining({ status: 'pendente' }));
        expect(updates(calls, 'broadcasts')).toContainEqual(expect.objectContaining({ status: 'pausado' }));
    });

    it('modelo não aprovado: pausa sem mandar', async () => {
        world({ template: [{ ...APPROVED[0], status: 'PAUSED' }] });
        const r = await processDueBroadcasts({ now: NOW, pauseMs: () => 0 });
        expect(r.paused).toBe(1);
        expect(tplMock).not.toHaveBeenCalled();
    });

    it('fora do horário não faz nada', async () => {
        const calls = world();
        const r = await processDueBroadcasts({ now: new Date('2026-12-10T02:00:00Z') });
        expect(r.note).toContain('horário');
        expect(calls).toHaveLength(0);
    });
});

describe('criar o disparo', () => {
    const input = { templateName: 'oferta_20261209_abcd', templateLanguage: 'pt_BR', audience: { who: 'todos' as const, stage: null, days: 0 }, confirmed: true };
    it('exige a confirmação de que aceitaram receber', async () => {
        fakeDb(() => undefined);
        expect(await createBroadcast(USER, { ...input, confirmed: false }, NOW)).toMatchObject({ ok: false });
    });
    it('grava a lista antes de ligar o envio', async () => {
        const calls = fakeDb(c => {
            if (c.table === 'profiles') return { data: { is_admin: true, crm_stages: null } };
            if (c.table === 'whatsapp_instances') return { data: OFFICIAL_ROW };
            if (c.table === 'rpc:broadcast_audience') {
                return { data: [{ contact_id: 'contato-1', whatsapp_id: CONTACT.whatsapp_id, phone: CONTACT.phone, name: 'maria', ai_tag: null, crm_stage: null, last_inbound: '2026-12-09T12:00:00Z', bought: false, open_order: false, last_broadcast: null }] };
            }
            if (c.table === 'broadcasts' && has(c, 'insert')) return { data: { id: 'disparo-novo' } };
            return { data: [] };
        });
        expect(await createBroadcast(USER, input, NOW)).toEqual({ ok: true, total: 1 });
        const order = calls.filter(c => (c.table === 'broadcasts' || c.table === 'broadcast_recipients') && (has(c, 'insert') || has(c, 'update')));
        expect(order.map(c => `${c.table}:${has(c, 'insert') ? 'insert' : 'update'}`)).toEqual(['broadcasts:insert', 'broadcast_recipients:insert', 'broadcasts:update']);
        expect(arg(order[0], 'insert')).toMatchObject({ status: 'pausado', total: 1, footer: BROADCAST_FOOTER });
        expect(arg(order[2], 'update')).toMatchObject({ status: 'enviando' });
    });
});

describe('lembrete de venda depois de um disparo', () => {
    it('não sai até a pessoa responder', async () => {
        fakeDb(c => {
            if (c.table === 'broadcast_recipients') return { data: [{ id: 'r1' }] };
            return { data: [] };
        });
        const reason = await deliveryFollowUpBlock(holder.client as never, { contactId: 'contato-1', lastInboundAt: null });
        expect(reason).toContain('disparo');
    });
});
