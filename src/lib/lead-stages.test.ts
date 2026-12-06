import { describe, it, expect } from 'vitest';
import { mapTagToStage } from './lead-stages';
import { CLASSIFIER_TAGS, PROTECTED_TAGS } from '@/services/whatsapp/rules';

describe('Kanban: etiqueta → coluna', () => {
    it('pedido para parar vai para Perdido; pedido de atendente para Humano', () => {
        expect(mapTagToStage('OPT_OUT')).toBe('PERDIDO');
        expect(mapTagToStage('HUMANO')).toBe('HUMANO');
        expect(mapTagToStage('ATENCAO')).toBe('HUMANO');
    });
    it('comprador vai para Fechado e temperatura não cai em Novo', () => {
        expect(mapTagToStage('COMPRADOR')).toBe('FECHADO');
        expect(mapTagToStage('PEDIDO_FECHADO')).toBe('FECHADO');
        expect(mapTagToStage('QUENTE')).toBe('INTERESSADO');
        expect(mapTagToStage('MORNO')).toBe('ATENDIMENTO');
    });
    it('toda etiqueta que o sistema grava tem coluna (nenhuma cai em Novo por engano)', () => {
        const all = [...CLASSIFIER_TAGS, ...PROTECTED_TAGS].filter(t => t !== 'NOVO_LEAD');
        for (const tag of all) expect(mapTagToStage(tag), tag).not.toBe('NOVO');
        expect(mapTagToStage(null)).toBe('NOVO');
    });
});
