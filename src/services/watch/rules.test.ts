import { describe, expect, it } from 'vitest';
import {
    adsWithoutOrders, adLine, alertMessage, ago, emptyEvaluation, isBusinessHours, isDue, isMetaTokenError,
    keyOf, maskPhone, parseMetaHealth, planAlerts, pushSummary, recoveryMessage, sendFailure, spHour,
    summaryMessage, summaryPush, waitingClients, type ChatMessage, type Evaluation, type OpenAlert, type Problem, type SummaryData,
} from './rules';

// 14/12/2026 15:00 em São Paulo = 18:00 UTC
const NOW = new Date('2026-12-14T18:00:00Z');
const minAgo = (m: number) => new Date(NOW.getTime() - m * 60_000).toISOString();

function ev(problems: Problem[], evaluated: string[]): Evaluation {
    return { problems, evaluated: new Set(evaluated) };
}
const prob = (kind: Problem['kind'], ref = '', title = 't'): Problem => ({ kind, ref, title, detail: '' });
const open = (kind: OpenAlert['kind'], ref: string, alerted: boolean, id = `${kind}-${ref}`): OpenAlert =>
    ({ id, kind, ref, title: 'x', first_seen_at: minAgo(30), alerted_at: alerted ? minAgo(25) : null });

describe('hora de São Paulo', () => {
    it('converte de UTC (SP = UTC-3)', () => {
        expect(spHour(NOW)).toBe(15);
        expect(spHour(new Date('2026-12-14T02:30:00Z'))).toBe(23);
        expect(spHour(new Date('2026-12-14T03:00:00Z'))).toBe(0);
    });
    it('lembretes só das 8h às 21h', () => {
        expect(isBusinessHours(new Date('2026-12-14T10:59:00Z'))).toBe(false); // 7:59
        expect(isBusinessHours(new Date('2026-12-14T11:00:00Z'))).toBe(true); // 8:00
        expect(isBusinessHours(new Date('2026-12-14T23:59:00Z'))).toBe(true); // 20:59
        expect(isBusinessHours(new Date('2026-12-15T00:00:00Z'))).toBe(false); // 21:00
    });
});

describe('planAlerts', () => {
    it('problema novo fica presente; alerta aberto que sumiu e foi conferido fecha', () => {
        const plan = planAlerts(
            [open('numero_desconectado', 'inst1', true), open('meta_chave', 'inst2', true)],
            ev([prob('envio_falhando', 'inst1')], ['numero_desconectado|inst1', 'envio_falhando|inst1']),
        );
        expect(plan.present.map(p => keyOf(p.kind, p.ref))).toEqual(['envio_falhando|inst1']);
        // número voltou: fecha e avisa; chave da Meta não foi conferida: continua aberta
        expect(plan.resolve).toEqual([{ id: 'numero_desconectado-inst1', announce: true }]);
    });

    it('"tipo|*" fecha todos daquele tipo que sumiram', () => {
        const plan = planAlerts(
            [open('pedido_para_lancar', 'p1', true), open('pedido_para_lancar', 'p2', true)],
            ev([prob('pedido_para_lancar', 'p2')], ['pedido_para_lancar|*']),
        );
        // tipo em lista não manda "resolvido"
        expect(plan.resolve).toEqual([{ id: 'pedido_para_lancar-p1', announce: false }]);
        expect(plan.present).toHaveLength(1);
    });

    it('alerta que nunca chegou a ser avisado fecha sem mandar "resolvido"', () => {
        const plan = planAlerts([open('numero_desconectado', 'i', false)], ev([], ['numero_desconectado|*']));
        expect(plan.resolve).toEqual([{ id: 'numero_desconectado-i', announce: false }]);
    });

    it('tipo desligado na tela fecha em silêncio e não abre nada', () => {
        const plan = planAlerts(
            [open('anuncio_sem_pedido', 'ad1:nenhum:1', true)],
            ev([prob('anuncio_sem_pedido', 'ad2:nenhum:1')], []),
            new Set(['anuncio_sem_pedido']),
        );
        expect(plan.resolve).toEqual([{ id: 'anuncio_sem_pedido-ad1:nenhum:1', announce: false }]);
        expect(plan.present).toEqual([]);
    });

    it('o mesmo problema repetido na rodada conta uma vez', () => {
        const plan = planAlerts([], ev([prob('meta_chave', 'i'), prob('meta_chave', 'i')], []));
        expect(plan.present).toHaveLength(1);
    });
});

describe('isDue', () => {
    it('número desconectado só avisa depois de 10 min', () => {
        expect(isDue({ kind: 'numero_desconectado', first_seen_at: minAgo(8), alerted_at: null }, NOW)).toBe(false);
        expect(isDue({ kind: 'numero_desconectado', first_seen_at: minAgo(10), alerted_at: null }, NOW)).toBe(true);
    });
    it('número caído avisa na 3ª rodada (10 min), mesmo com a rodada uns segundos adiantada', () => {
        expect(isDue({ kind: 'numero_desconectado', first_seen_at: minAgo(5), alerted_at: null }, NOW)).toBe(false);
        expect(isDue({ kind: 'numero_desconectado', first_seen_at: new Date(NOW.getTime() - 9.8 * 60_000).toISOString(), alerted_at: null }, NOW)).toBe(true);
    });
    it('já avisado não avisa de novo', () => {
        expect(isDue({ kind: 'meta_chave', first_seen_at: minAgo(60), alerted_at: minAgo(50) }, NOW)).toBe(false);
    });
    it('lembrete de trabalho espera o horário comercial; o que quebra avisa de madrugada', () => {
        const night = new Date('2026-12-14T06:00:00Z'); // 3h em SP
        expect(isDue({ kind: 'pedido_para_lancar', first_seen_at: '2026-12-14T05:00:00Z', alerted_at: null }, night)).toBe(false);
        expect(isDue({ kind: 'meta_chave', first_seen_at: '2026-12-14T05:00:00Z', alerted_at: null }, night)).toBe(true);
    });
});

describe('waitingClients', () => {
    const msg = (id: string, contact: string, fromMe: boolean, min: number, extra: Partial<ChatMessage> = {}): ChatMessage =>
        ({ id, contact_id: contact, instance_id: 'meta', from_me: fromMe, status: fromMe ? 'sent' : 'delivered', created_at: minAgo(min), type: 'text', content: 'oi', ...extra });

    it('acha quem ficou sem resposta e marca a primeira mensagem sem resposta', () => {
        const list = waitingClients([
            msg('a1', 'ana', false, 30), msg('a2', 'ana', true, 29), msg('a3', 'ana', false, 20), msg('a4', 'ana', false, 15, { content: 'quero comprar' }),
            msg('b1', 'bia', false, 30), msg('b2', 'bia', true, 28),
            msg('c1', 'cris', false, 5),
        ], NOW, { minMinutes: 10, maxHours: 24 });
        expect(list).toHaveLength(1);
        expect(list[0]).toMatchObject({ contact_id: 'ana', first_message_id: 'a3', minutes: 20, snippet: '"quero comprar"' });
    });

    it('resposta que falhou ao sair não conta como resposta', () => {
        const list = waitingClients([msg('x1', 'x', false, 20), msg('x2', 'x', true, 19, { status: 'failed' })], NOW, { minMinutes: 10, maxHours: 24 });
        expect(list.map(w => w.first_message_id)).toEqual(['x1']);
    });

    it('áudio aparece como áudio; espera velha demais fica de fora', () => {
        const list = waitingClients([
            msg('y1', 'y', false, 12, { type: 'audio', content: null }),
            msg('z1', 'z', false, 25 * 60),
        ], NOW, { minMinutes: 10, maxHours: 24 });
        expect(list).toHaveLength(1);
        expect(list[0].snippet).toBe('🎤 áudio');
    });
});

describe('sendFailure', () => {
    const ok = { status: 'delivered', error_message: null, error_code: null };
    const bad = (e: string) => ({ status: 'failed', error_message: e, error_code: null });
    it('precisa de 3 falhas e 30% dos envios', () => {
        expect(sendFailure([bad('a'), bad('a'), ok])).toBeNull();
        expect(sendFailure([bad('a'), bad('a'), bad('b'), ...Array(7).fill(ok)])).toEqual({ failed: 3, total: 10, topError: 'a' });
        expect(sendFailure([bad('a'), bad('a'), bad('a'), ...Array(8).fill(ok)])).toBeNull();
    });
});

describe('Meta', () => {
    it('chave recusada = código 190 ou 102', () => {
        expect(isMetaTokenError({ code: 190 })).toBe(true);
        expect(isMetaTokenError({ code: '102' })).toBe(true);
        expect(isMetaTokenError({ code: 4 })).toBe(false);
        expect(isMetaTokenError(undefined)).toBe(false);
    });
    it('lê o health_status e os motivos do bloqueio', () => {
        expect(parseMetaHealth({ health_status: { can_send_message: 'AVAILABLE', entities: [] } })).toEqual({ state: 'AVAILABLE', reasons: [] });
        const blocked = parseMetaHealth({
            health_status: {
                can_send_message: 'BLOCKED',
                entities: [
                    { entity_type: 'PHONE_NUMBER', can_send_message: 'AVAILABLE' },
                    { entity_type: 'WABA', can_send_message: 'BLOCKED', errors: [{ error_code: 141010, error_description: 'Business not verified', possible_solution: 'Verify your business' }] },
                ],
            },
        });
        expect(blocked).toEqual({ state: 'BLOCKED', reasons: ['Business not verified — Verify your business'] });
        expect(parseMetaHealth(null)).toEqual({ state: null, reasons: [] });
        expect(parseMetaHealth({ health_status: { can_send_message: 'algo' } }).state).toBeNull();
    });
});

describe('adsWithoutOrders', () => {
    const today = '2026-12-12';
    const yesterday = '2026-12-11';
    const spendDays = (ad: string, name: string, values: [string, number][]) => values.map(([day, spend]) => ({ ad_id: ad, ad_name: name, day, spend }));
    const leads = (ad: string, n: number, at = '2026-12-10T15:00:00Z') => Array.from({ length: n }, () => ({ ad_id: ad, at }));

    it('caso real: "02" gastou R$ 21,76 e trouxe 21 conversas sem pedido', () => {
        const list = adsWithoutOrders({
            spend: spendDays('ad02', '02', [['2026-12-07', 3.1], ['2026-12-09', 4.5], ['2026-12-10', 5], ['2026-12-11', 4.6], ['2026-12-12', 4.56]]),
            leads: leads('ad02', 21),
            orders: [],
            limits: { spend: 20, conversations: 15 },
            today, yesterday,
        });
        expect(list).toEqual([{ ad_id: 'ad02', name: '02', spend: 21.76, conversations: 21, since: '2026-12-07', sinceLastOrder: false, level: 1, marker: 'nenhum' }]);
        expect(adLine(list[0])).toBe('"02": R$ 21,76 e 21 conversas, nenhum pedido desde 07/12');
    });

    it('passa para o nível 2 no dobro de qualquer limite', () => {
        const [a] = adsWithoutOrders({ spend: spendDays('a', 'A', [[today, 5]]), leads: leads('a', 30), orders: [], limits: { spend: 20, conversations: 15 }, today, yesterday });
        expect(a.level).toBe(2);
    });

    it('pedido novo zera a conta (conta só o que veio depois)', () => {
        const list = adsWithoutOrders({
            spend: spendDays('a', 'A', [['2026-12-08', 15], ['2026-12-10', 6], [today, 3]]),
            leads: [...leads('a', 10, '2026-12-08T12:00:00Z'), ...leads('a', 2, '2026-12-11T12:00:00Z')],
            orders: [{ ad_id: 'a', order_id: 'o1', at: '2026-12-09T15:00:00Z' }],
            limits: { spend: 20, conversations: 15 },
            today, yesterday,
        });
        expect(list).toEqual([]); // depois do pedido: R$ 9 e 2 conversas
    });

    it('anúncio parado (sem gasto hoje nem ontem) não avisa; limite 0 desliga aquela medida', () => {
        expect(adsWithoutOrders({ spend: spendDays('a', 'A', [['2026-12-05', 50]]), leads: [], orders: [], limits: { spend: 20, conversations: 15 }, today, yesterday })).toEqual([]);
        const [a] = adsWithoutOrders({ spend: spendDays('a', 'A', [[today, 1]]), leads: leads('a', 15), orders: [], limits: { spend: 0, conversations: 15 }, today, yesterday });
        expect(a.level).toBe(1);
    });
});

describe('textos', () => {
    it('junta os tipos em lista num bloco só, com o que fazer', () => {
        const text = alertMessage([
            { kind: 'numero_desconectado', ref: 'i', title: 'Número desconectado: Suporte', detail: 'Leia o QR Code.' },
            { kind: 'pedido_para_lancar', ref: 'p1', title: 'Maria — Body — R$ 197,00 (há 3 h)', detail: '' },
            { kind: 'pedido_para_lancar', ref: 'p2', title: 'João — Body — R$ 197,00 (há 2 h)', detail: '' },
        ]);
        expect(text).toContain('🚨 *Vigia do CodControl*');
        expect(text).toContain('📵 *Número desconectado: Suporte*\nLeia o QR Code.');
        expect(text).toContain('📦 *2 pedidos esperando você lançar na Logzz*\n• Maria');
        expect(text).toContain('Se já lançou, marque como lançado em Pedidos.');
    });

    it('aviso no celular resume a lista', () => {
        expect(pushSummary([prob('cliente_esperando', 'a'), prob('cliente_esperando', 'b'), prob('meta_chave', 'i')]))
            .toEqual({ title: '🚨 2 clientes sem resposta há mais de 10 min', body: 'E mais 1 aviso(s). Toque para ver.' });
        expect(pushSummary([prob('meta_chave', 'i', 'A Meta recusou a chave')]).title).toBe('🚨 A Meta recusou a chave');
    });

    it('resolvido', () => {
        expect(recoveryMessage(['Número desconectado: Suporte'])).toBe('✅ *Vigia do CodControl: voltou ao normal*\n• Número desconectado: Suporte');
    });

    it('formatação', () => {
        expect(ago(minAgo(14), NOW)).toBe('há 14 min');
        expect(ago(minAgo(180), NOW)).toBe('há 3 h');
        expect(ago(minAgo(60 * 72), NOW)).toBe('há 3 dias');
        expect(maskPhone('5598988426359')).toBe('(98) ****-6359');
        expect(emptyEvaluation().problems).toEqual([]);
    });
});

describe('summaryMessage', () => {
    const base: SummaryData = {
        day: '2026-12-13', newContacts: 0, newFromAds: 0, orders: 0, ordersValue: 0, spend: null, profit7d: null,
        delivered: 0, frustrated: 0, canceled: 0, deliveriesToday: 0, toLaunch: 0, waitingForYou: 0, aiMissed: 0,
        adsWithoutOrders: [], vigiaOn: true, openProblems: [], credits: null,
    };

    it('dia parado', () => {
        expect(summaryMessage(base)).toBe([
            '☀️ *Bom dia! Resumo de ontem (13/12)*', '',
            'Ontem foi um dia parado: nenhuma conversa nova e nenhum pedido.', '',
            '📋 Nada pendente para hoje.', '',
            '🛡️ Vigia: tudo funcionando.',
        ].join('\n'));
    });

    it('dia com movimento', () => {
        const text = summaryMessage({
            ...base, newContacts: 12, newFromAds: 9, orders: 2, ordersValue: 394, spend: 22.84,
            profit7d: { profit: 120, forecast: 310 }, delivered: 1, frustrated: 1, deliveriesToday: 3, toLaunch: 1, waitingForYou: 2,
            adsWithoutOrders: [{ ad_id: 'a', name: '02', spend: 21.76, conversations: 21, since: '2026-12-07', sinceLastOrder: false, level: 1, marker: 'nenhum' }],
            openProblems: ['Número desconectado: Suporte'], credits: 'R$ 12,30',
        });
        expect(text).toContain('💬 Conversas novas: *12* (9 de anúncio)');
        expect(text).toContain('🛒 Pedidos: *2* · R$ 394,00');
        expect(text).toContain('📣 Anúncios: R$ 22,84 · R$ 11,42 por pedido');
        expect(text).toContain('🚚 Logzz: 1 entregue · 1 frustrado');
        expect(text).toContain('💰 Lucro 7 dias (só entregues): R$ 120,00 · previsto R$ 310,00');
        expect(text).toContain('📋 *Para hoje*\n• 3 entregas marcadas\n• 1 pedido para lançar na Logzz\n• 2 clientes esperando você responder');
        expect(text).toContain('📉 *Anúncios sem pedido*\n• "02": R$ 21,76 e 21 conversas, nenhum pedido desde 07/12');
        expect(text).toContain('🛡️ Vigia: 1 problema aberto: Número desconectado: Suporte');
        expect(text).toContain('💳 Créditos de IA: R$ 12,30');
    });

    it('gasto sem pedido aparece como "nenhum pedido"', () => {
        expect(summaryMessage({ ...base, newContacts: 5, spend: 10 })).toContain('📣 Anúncios: R$ 10,00 · nenhum pedido');
    });

    it('quem vende por link (sem pedidos no CRM) não vê "pedidos" nem "nenhum pedido"', () => {
        const d = { ...base, newContacts: 8, newFromAds: 4, spend: 20, tracksOrders: false };
        const text = summaryMessage(d);
        expect(text).not.toContain('Pedidos');
        expect(text).not.toContain('nenhum pedido');
        expect(text).toContain('📣 Anúncios: R$ 20,00 · R$ 5,00 por conversa');
        expect(summaryPush(d).body).toBe('8 conversas · R$ 20,00 em anúncios');
        expect(summaryMessage({ ...base, tracksOrders: false })).toContain('nenhuma conversa nova.');
    });
});
