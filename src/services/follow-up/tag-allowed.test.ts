import { describe, it, expect } from 'vitest';
import { tagAllowedForFollowUp } from './schedule';

describe('etiqueta que deixa mandar lembrete', () => {
    const allowed = ['NOVO_LEAD', 'INTERESSADO', 'MORNO'];
    it('sem etiqueta conta como NOVO_LEAD', () => {
        expect(tagAllowedForFollowUp(allowed, null)).toBe(true);
        expect(tagAllowedForFollowUp(allowed, '')).toBe(true);
        expect(tagAllowedForFollowUp(['INTERESSADO'], '')).toBe(false);
    });
    it('etiqueta fora da lista continua bloqueada; lista vazia libera', () => {
        expect(tagAllowedForFollowUp(allowed, 'HUMANO')).toBe(false);
        expect(tagAllowedForFollowUp(allowed, 'INTERESSADO')).toBe(true);
        expect(tagAllowedForFollowUp([], 'QUALQUER')).toBe(true);
    });
});
