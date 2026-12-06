import { describe, it, expect } from 'vitest';
import {
    averageResponseSeconds, formatDuration, percentChange, salesSummary,
    isInstanceOnline, conversionRate, dayKey, startOfTodaySP,
} from './dashboard-metrics';

const msg = (conv: string, from_me: boolean, iso: string) => ({ conversation_id: conv, from_me, created_at: iso });

describe('averageResponseSeconds', () => {
    it('mede da primeira mensagem da cliente até a resposta', () => {
        const r = averageResponseSeconds([
            msg('a', false, '2026-12-06T12:00:00Z'),
            msg('a', false, '2026-12-06T12:00:20Z'),
            msg('a', true, '2026-12-06T12:00:30Z'),
            msg('a', true, '2026-12-06T12:00:35Z'),
            msg('b', false, '2026-12-06T13:00:00Z'),
            msg('b', true, '2026-12-06T13:00:10Z'),
        ]);
        expect(r.count).toBe(2);
        expect(r.avg).toBe(20);
    });
    it('ignora mensagens da loja sem pergunta antes e esperas longas demais', () => {
        const r = averageResponseSeconds([
            msg('a', true, '2026-12-06T12:00:00Z'),
            msg('a', false, '2026-12-06T12:01:00Z'),
            msg('a', true, '2026-12-07T12:01:00Z'),
        ]);
        expect(r).toEqual({ avg: null, count: 0 });
    });
});

describe('formatDuration', () => {
    it('formata', () => {
        expect(formatDuration(null)).toBe('—');
        expect(formatDuration(45)).toBe('45s');
        expect(formatDuration(80)).toBe('1min 20s');
        expect(formatDuration(120)).toBe('2min');
        expect(formatDuration(7500)).toBe('2h 05min');
    });
});

describe('percentChange / conversionRate', () => {
    it('não inventa comparação quando ontem foi zero', () => {
        expect(percentChange(5, 0)).toBeNull();
        expect(percentChange(15, 10)).toBe(50);
        expect(percentChange(5, 10)).toBe(-50);
        expect(conversionRate(1, 0)).toBeNull();
        expect(conversionRate(1, 4)).toBe(25);
    });
});

describe('dias no horário de Brasília', () => {
    it('23h de Brasília ainda é o mesmo dia', () => {
        expect(dayKey('2026-12-07T01:30:00Z')).toBe('2026-12-06');
        expect(startOfTodaySP(new Date('2026-12-07T01:30:00Z')).toISOString()).toBe('2026-12-06T03:00:00.000Z');
    });
});

describe('salesSummary', () => {
    const now = new Date('2026-12-06T18:00:00Z');
    it('soma hoje, ontem e 7 dias sem cancelados', () => {
        const s = salesSummary([
            { created_at: '2026-12-06T15:00:00Z', status: 'lancar', total_price: 89 },
            { created_at: '2026-12-06T16:00:00Z', status: 'cancelado', total_price: 140 },
            { created_at: '2026-12-05T15:00:00Z', status: 'entregue', total_price: '140' },
            { created_at: '2026-12-01T15:00:00Z', status: 'lancado', total_price: 100 },
            { created_at: '2026-11-20T15:00:00Z', status: 'lancar', total_price: 100 },
        ], now);
        expect(s.todayCount).toBe(1);
        expect(s.todayValue).toBe(89);
        expect(s.yesterdayCount).toBe(1);
        expect(s.yesterdayValue).toBe(140);
        expect(s.toLaunch).toBe(2);
        expect(s.last7).toHaveLength(7);
        expect(s.last7[6].day).toBe('2026-12-06');
        expect(s.last7.reduce((n, d) => n + d.pedidos, 0)).toBe(3);
    });
});

describe('isInstanceOnline', () => {
    it('Meta vale o teste de conexão; Evolution vale o status', () => {
        expect(isInstanceOnline({ provider_type: 'META', status: 'disconnected', meta_status: 'verified' })).toBe(true);
        expect(isInstanceOnline({ provider_type: 'META', status: 'disconnected', meta_status: 'error' })).toBe(false);
        expect(isInstanceOnline({ provider_type: 'EVOLUTION', status: 'connected' })).toBe(true);
        expect(isInstanceOnline({ provider_type: 'EVOLUTION', status: 'qr_code' })).toBe(false);
    });
});
