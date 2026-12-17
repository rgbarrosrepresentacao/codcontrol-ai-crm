import { describe, it, expect } from 'vitest';
import { historyForAI, ownerActiveRecently, isReturningAdClick, salesStageHint, skipRepeatedEmoji, isEmojiOnly, OWNER_MESSAGE_TAG, type HistoryRow } from './sales-flow';
import { nextBusinessDay, brDayLabel, buildDateTimeContext, stripBotMarkers, isBrazilHoliday } from './rules';
import { KnowledgeService } from './knowledge';
import { knowledgeMediaId, knowledgeMediaViewUrl } from '@/lib/chat-media-url';
import { kitEachNote } from '@/services/follow-up/product-info';

const now = new Date('2026-12-16T20:00:00Z'); // quarta, 17:00 em Brasília
const ago = (min: number) => new Date(now.getTime() - min * 60_000).toISOString();
const c = (content: string, min: number): HistoryRow => ({ content, from_me: false, ai_generated: false, created_at: ago(min) });
const ia = (content: string, min: number): HistoryRow => ({ content, from_me: true, ai_generated: true, created_at: ago(min) });
const dono = (content: string, min: number): HistoryRow => ({ content, from_me: true, ai_generated: false, created_at: ago(min) });

describe('mensagens do dono', () => {
    it('vão marcadas para a IA; as da IA não', () => {
        const h = historyForAI([c('oi', 30), ia('Oi! R$ 139,99', 29), dono('Faço por R$ 130 pra você', 20)]);
        expect(h[1].content).toBe('Oi! R$ 139,99');
        expect(h[2]).toEqual({ role: 'assistant', content: `${OWNER_MESSAGE_TAG} Faço por R$ 130 pra você` });
    });
    it('a IA espera se o dono escreveu há menos de 10 min', () => {
        expect(ownerActiveRecently([dono('oi', 5), c('ok', 1)], now)).toBe(true);
        expect(ownerActiveRecently([dono('oi', 30), c('ok', 1)], now)).toBe(false);
        expect(ownerActiveRecently([ia('oi', 2), c('ok', 1)], now)).toBe(false);
    });
});

describe('cliente que clica de novo no anúncio', () => {
    it('detecta quando já houve conversa', () => {
        expect(isReturningAdClick('Olá! Quero saber mais sobre o Body Modelador', [ia('Oi!', 300), c('Olá! Quero saber mais sobre o Body Modelador', 0)], now)).toBe(true);
    });
    it('primeira vez não conta', () => {
        expect(isReturningAdClick('Olá! Quero saber mais sobre o Body Modelador', [c('Olá! Quero saber mais sobre o Body Modelador', 0)], now)).toBe(false);
        expect(isReturningAdClick('qual o preço?', [ia('Oi!', 300)], now)).toBe(false);
    });
});

describe('etapa da venda', () => {
    const rows = [c('oi', 10), ia('Custa R$ 139,99. Qual cor?', 9), c('preto', 1)];
    it('viu o preço e sem CEP → pedir o CEP', () => {
        expect(salesStageHint({ rows, hasCep: false, saleMode: 'cod', isBuyer: false })).toContain('CEP');
    });
    it('não pede quando já tem CEP, é venda por link, é compradora ou não viu o preço', () => {
        expect(salesStageHint({ rows, hasCep: true, saleMode: 'cod', isBuyer: false })).toBeNull();
        expect(salesStageHint({ rows, hasCep: false, saleMode: 'link', isBuyer: false })).toBeNull();
        expect(salesStageHint({ rows, hasCep: false, saleMode: 'cod', isBuyer: true })).toBeNull();
        expect(salesStageHint({ rows: [c('oi', 2), ia('Qual seu número?', 1)], hasCep: false, saleMode: 'cod', isBuyer: false })).toBeNull();
        expect(salesStageHint({ rows: [...rows, c('27198-506', 0)], hasCep: false, saleMode: 'cod', isBuyer: false })).toBeNull();
    });
});

describe('emoji atrás de emoji', () => {
    it('emoji só', () => {
        expect(isEmojiOnly('👍')).toBe(true);
        expect(isEmojiOnly('😍😍 ')).toBe(true);
        expect(isEmojiOnly('ok 👍')).toBe(false);
    });
    it('não responde o segundo emoji logo depois de responder o primeiro', () => {
        expect(skipRepeatedEmoji([ia('Qual número?', 3), c('👍', 2), ia('Qual número você usa?', 2), c('👍', 0)], now)).toBe(true);
    });
    it('responde o primeiro emoji e emoji depois de texto', () => {
        expect(skipRepeatedEmoji([ia('Qual número?', 3), c('👍', 0)], now)).toBe(false);
        expect(skipRepeatedEmoji([c('quanto custa?', 3), ia('R$ 139,99', 2), c('👍', 0)], now)).toBe(false);
        expect(skipRepeatedEmoji([c('👍', 20), ia('Qual número?', 19), c('👍', 0)], now)).toBe(false);
    });
});

describe('próximo dia útil (Brasília)', () => {
    it('quarta → quinta', () => {
        expect(brDayLabel(nextBusinessDay(now))).toBe('quinta-feira, 17/12');
    });
    it('quinta 24/12 → segunda 28/12 (pula Natal e fim de semana)', () => {
        expect(brDayLabel(nextBusinessDay(new Date('2026-12-24T15:00:00Z')))).toBe('segunda-feira, 28/12');
    });
    it('quinta 31/12 → segunda 04/01', () => {
        expect(brDayLabel(nextBusinessDay(new Date('2026-12-31T15:00:00Z')))).toBe('segunda-feira, 04/01');
    });
    it('23h de sexta em Brasília já é sábado em UTC: conta pelo dia de Brasília', () => {
        expect(brDayLabel(nextBusinessDay(new Date('2026-12-19T02:00:00Z')))).toBe('segunda-feira, 21/12');
    });
    it('sexta-feira santa 2027 (26/03)', () => {
        expect(isBrazilHoliday(new Date(Date.UTC(2027, 2, 26)))).toBe(true);
    });
    it('o contexto traz os dias prontos', () => {
        const t = buildDateTimeContext(now);
        expect(t).toContain('Amanhã: quinta-feira, 17/12');
        expect(t).toContain('Próximo dia útil');
    });
});

describe('marcadores nunca chegam na cliente', () => {
    it('marcador de foto com espaços é lido e tirado', () => {
        const items = [{ id: '9da73d39-77dc-48de-a36a-eff0061658ee', name: 'foto' }];
        const r = KnowledgeService.detectMediaTrigger('Olha ele no corpo 😍 [ SEND_MEDIA:9da73d39-77dc-48de-a36a-eff0061658ee ]', items);
        expect(r.item?.id).toBe(items[0].id);
        expect(r.cleanReply).toBe('Olha ele no corpo 😍');
    });
    it('o filtro final tira qualquer marcador', () => {
        expect(stripBotMarkers('Oi! [MÍDIA ENVIADA: 9da73d39 | Body] Tudo bem?')).toBe('Oi! Tudo bem?');
        expect(stripBotMarkers('[DONO DA LOJA ESCREVEU] Faço por 130')).toBe('Faço por 130');
        expect(stripBotMarkers('[PEDIDO REGISTRADO]')).toBe('');
        expect(stripBotMarkers('Kit com 2 [preto e bege] por R$ 179,99')).toBe('Kit com 2 [preto e bege] por R$ 179,99');
        expect(stripBotMarkers('📋 *Resumo do pedido*\n• Nome: Ana')).toBe('📋 *Resumo do pedido*\n• Nome: Ana');
    });
});

describe('foto da IA no Chat ao Vivo', () => {
    const id = '9da73d39-77dc-48de-a36a-eff0061658ee';
    it('lê o id do aviso salvo', () => {
        expect(knowledgeMediaId(`[MÍDIA ENVIADA: ${id} | Body DivaSlim - no corpo]`)).toBe(id);
        expect(knowledgeMediaId('oi')).toBeNull();
    });
    it('usa o arquivo guardado; nas antigas abre pelo id', () => {
        expect(knowledgeMediaViewUrl(`[MÍDIA ENVIADA: ${id} | x]`, 'https://x.supabase.co/storage/v1/object/public/funnel-assets/a.jpg')).toBe('https://x.supabase.co/storage/v1/object/public/funnel-assets/a.jpg');
        expect(knowledgeMediaViewUrl(`[MÍDIA ENVIADA: ${id} | x]`, 'https://x.supabase.co/storage/v1/object/public/chat-media/u1/c1/a.jpg')).toBe('/api/media/u1/c1/a.jpg');
        expect(knowledgeMediaViewUrl(`[MÍDIA ENVIADA: ${id} | x]`)).toBe(`/api/knowledge-media/${id}`);
    });
});

describe('valor de cada peça no kit', () => {
    it('sempre com "menos de" quando não é redondo', () => {
        expect(kitEachNote(179.99, 2)).toContain('menos de R$ 90 cada');
        expect(kitEachNote(119.99, 2)).toContain('menos de R$ 60 cada');
        expect(kitEachNote(140, 3)).toContain('menos de R$ 47 cada');
        expect(kitEachNote(180, 2)).toContain('R$ 90 cada');
    });
});
