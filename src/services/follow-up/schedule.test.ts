import { describe, it, expect } from 'vitest';
import { secondTouchDueAt, touchWaitReason, insideAllowedHours, spMinuteOfDay, type TouchInput } from './schedule';

/** Hora de Brasília → ms UTC. */
const sp = (s: string) => Date.parse(`${s}:00-03:00`);
const iso = (t: number) => new Date(t).toISOString();

const base = (over: Partial<TouchInput>): TouchInput => ({
    touchNumber: 1, now: 0, ourLastAt: 0, clientLastAt: 0, prevTouchAt: null,
    delayMinutes: 60, start: '08:00', end: '21:00', isMeta: true, ...over,
});

describe('relógio de Brasília', () => {
    it('minuto do dia e horário permitido', () => {
        expect(spMinuteOfDay(sp('2026-12-08T08:30'))).toBe(8 * 60 + 30);
        expect(insideAllowedHours(sp('2026-12-08T20:59'), '08:00', '21:00')).toBe(true);
        expect(insideAllowedHours(sp('2026-12-08T21:30'), '08:00', '21:00')).toBe(false);
        expect(insideAllowedHours(sp('2026-12-08T07:00'), '08:00', '21:00')).toBe(false);
    });
});

describe('toque 1: uma hora depois da nossa última mensagem', () => {
    const ourLast = sp('2026-12-08T10:00');
    it('espera a hora passar e depois libera', () => {
        expect(touchWaitReason(base({ now: sp('2026-12-08T10:59'), ourLastAt: ourLast, clientLastAt: sp('2026-12-08T09:58') }))).not.toBeNull();
        expect(touchWaitReason(base({ now: sp('2026-12-08T11:00'), ourLastAt: ourLast, clientLastAt: sp('2026-12-08T09:58') }))).toBeNull();
    });
    it('API Oficial: janela de 24 h fechada não manda nada', () => {
        const r = touchWaitReason(base({ now: sp('2026-12-09T09:30'), ourLastAt: ourLast, clientLastAt: sp('2026-12-08T09:58') }));
        expect(r).toContain('24 h');
    });
    it('número por QR Code (Evolution) não tem janela', () => {
        expect(touchWaitReason(base({ isMeta: false, now: sp('2026-12-09T11:00'), ourLastAt: ourLast, clientLastAt: sp('2026-12-08T09:58') }))).toBeNull();
    });
});

describe('toque 2: ~20 h depois da cliente, antes de fechar a janela', () => {
    it('dentro do horário: 20 h depois', () => {
        expect(iso(secondTouchDueAt(sp('2026-12-08T14:00'), sp('2026-12-08T15:00'), '08:00', '21:00'))).toBe(iso(sp('2026-12-09T10:00')));
    });
    it('cairia de madrugada e a janela ainda alcança a manhã: sai às 8h', () => {
        expect(iso(secondTouchDueAt(sp('2026-12-08T10:00'), sp('2026-12-08T11:00'), '08:00', '21:00'))).toBe(iso(sp('2026-12-09T08:00')));
    });
    it('cairia à noite e a janela fecha antes da manhã: sai antes do fim do horário', () => {
        expect(iso(secondTouchDueAt(sp('2026-12-08T02:00'), sp('2026-12-08T08:00'), '08:00', '21:00'))).toBe(iso(sp('2026-12-08T20:30')));
    });
    it('respeita pelo menos 2 h depois do toque 1', () => {
        expect(iso(secondTouchDueAt(sp('2026-12-08T02:00'), sp('2026-12-08T19:45'), '08:00', '21:00'))).toBe(iso(sp('2026-12-08T21:45')));
    });
    it('na API Oficial, se o toque 2 só caberia depois da janela, não manda', () => {
        const r = touchWaitReason(base({
            touchNumber: 2, now: sp('2026-12-09T00:50'), ourLastAt: sp('2026-12-08T19:45'),
            clientLastAt: sp('2026-12-08T02:00'), prevTouchAt: sp('2026-12-08T19:45'),
        }));
        expect(r).not.toBeNull();
    });
    it('libera na hora certa', () => {
        const input = base({ touchNumber: 2, ourLastAt: sp('2026-12-08T15:00'), clientLastAt: sp('2026-12-08T14:00'), prevTouchAt: sp('2026-12-08T15:00') });
        expect(touchWaitReason({ ...input, now: sp('2026-12-09T09:59') })).not.toBeNull();
        expect(touchWaitReason({ ...input, now: sp('2026-12-09T10:00') })).toBeNull();
    });
});
