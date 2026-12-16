import { describe, it, expect } from 'vitest';
import { leadSummaryView, summaryWhen } from './lead-summary';

const now = new Date('2026-12-16T15:00:00Z'); // 12:00 em Brasília

describe('resumo da cliente no chat', () => {
    it('monta as 3 linhas e o selo da fase', () => {
        const v = leadSummaryView({
            lead_summary: 'Silvania usa G e quer o Body.',
            main_objection: 'Insegura com troca.',
            next_best_action: 'Explicar a garantia de 7 dias.',
            buying_stage: 'quente',
            updated_at: '2026-12-16T13:30:00Z',
        }, now);
        expect(v).toEqual({
            stage: { label: 'Quente', tone: 'orange' },
            want: 'Silvania usa G e quer o Body.',
            blocker: 'Insegura com troca.',
            next: 'Explicar a garantia de 7 dias.',
            when: 'hoje às 10:30',
        });
    });

    it('sem ficha ou ficha vazia: não mostra nada', () => {
        expect(leadSummaryView(null, now)).toBeNull();
        expect(leadSummaryView({}, now)).toBeNull();
        expect(leadSummaryView({ lead_summary: '  ', main_objection: 'Nenhuma', next_best_action: 'N/A' }, now)).toBeNull();
    });

    it('linha vazia some; fase desconhecida fica sem selo; resumo antigo fica sem hora', () => {
        const v = leadSummaryView({ lead_summary: 'Quer o kit.', main_objection: 'nenhuma', buying_stage: 'xyz' }, now);
        expect(v?.blocker).toBeNull();
        expect(v?.stage).toBeNull();
        expect(v?.when).toBeNull();
        expect(leadSummaryView({ lead_summary: 'x', buying_stage: 'precisa_humano' }, now)?.stage?.label).toBe('Precisa de você');
    });

    it('hora do resumo em Brasília', () => {
        expect(summaryWhen('2026-12-15T22:43:00Z', now)).toBe('ontem às 19:43');
        expect(summaryWhen('2026-12-13T21:47:00Z', now)).toBe('13/12 às 18:47');
        expect(summaryWhen('lixo', now)).toBeNull();
    });
});
