import { describe, it, expect } from 'vitest';
import { entryTitle, sizeChange, restoreTarget, SOURCE_LABEL } from './history';

describe('histórico das regras da IA', () => {
    it('título de cada troca', () => {
        expect(entryTitle({ kind: 'manual', target_name: 'Body Modelador DivaSlim' })).toBe('Manual de vendas · Body Modelador DivaSlim');
        expect(entryTitle({ kind: 'manual', target_name: null })).toBe('Manual de vendas');
        expect(entryTitle({ kind: 'lembretes', target_name: 'Texto dos lembretes' })).toBe('Texto dos lembretes');
        expect(entryTitle({ kind: 'regras_gerais', target_name: 'Camila' })).toBe('Regras gerais da IA');
    });
    it('tamanho antes e depois', () => {
        expect(sizeChange({ old_text: 'x'.repeat(6270), new_length: 6734 }).replace(/\s/g, ' ')).toBe('6.270 → 6.734 letras');
        expect(sizeChange({ old_text: 'abc', new_length: null })).toBe('3 letras');
    });
    it('onde cada texto mora para voltar atrás', () => {
        expect(restoreTarget('manual')).toEqual({ table: 'campaigns', column: 'system_prompt' });
        expect(restoreTarget('regras_gerais')).toEqual({ table: 'ai_configurations', column: 'system_prompt' });
        expect(restoreTarget('lembretes')).toEqual({ table: 'followup_settings', column: 'custom_prompt' });
        expect(SOURCE_LABEL.painel).toBe('você, pelo painel');
    });
});
