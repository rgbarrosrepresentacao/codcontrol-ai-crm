import { describe, it, expect } from 'vitest';
import { flowFromRows, flowProblems, insertStep, moveStep, newStep, removeStep, rowsFromFlow, TEMPLATES, updateStep, type Flow } from './model';

describe('editor de funil', () => {
    it('salva e abre de novo sem perder caminhos nem blocos', () => {
        const flow: Flow = { startId: 'inicio', loose: [], steps: TEMPLATES[0].build() };
        const { rows, edges } = rowsFromFlow(flow, 'f1');
        const back = flowFromRows(rows, edges);
        expect(back.startId).toBe('inicio');
        expect(back.steps.map(s => s.type)).toEqual(['text', 'audio', 'image', 'text', 'condition']);
        expect(back.steps[4].yes.map(s => s.type)).toEqual(['text']);
        expect(back.steps[4].no.map(s => s.type)).toEqual(['text']);
        expect(back.steps[0].waitForReply).toBe(true);
        expect(back.loose).toHaveLength(0);
    });

    it('abre funil antigo sem ligações na ordem da lista', () => {
        const rows = ['start', 'text', 'delay', 'image'].map((type, i) => ({ id: type, node_type: type, order_index: i, delay_seconds: type === 'delay' ? 10 : 0 }));
        const flow = flowFromRows(rows, []);
        expect(flow.steps.map(s => s.type)).toEqual(['text', 'delay', 'image']);
        expect(flow.steps[1].delaySeconds).toBe(10);
    });

    it('bloco sem ligação fica solto e não entra na sequência', () => {
        const flow: Flow = { startId: 's', steps: [], loose: [newStep('text', { content: 'x' }, 'solto')] };
        const { rows, edges } = rowsFromFlow(flow, 'f1');
        expect(edges).toHaveLength(0);
        expect(flowFromRows(rows, edges).loose.map(s => s.id)).toEqual(['solto']);
    });

    it('aponta o que falta antes de ligar', () => {
        const flow: Flow = { startId: 's', loose: [], steps: TEMPLATES[0].build() };
        const messages = flowProblems(flow).map(p => p.message);
        expect(messages).toContain('Grave ou envie o áudio');
        expect(messages).toContain('Complete o trecho entre [colchetes]');
    });

    it('muda um bloco dentro de um caminho pelo id', () => {
        const flow: Flow = { startId: 's', loose: [], steps: TEMPLATES[0].build() };
        const target = flow.steps[4].no[0].id;
        expect(updateStep(flow, target, { content: 'novo' }).steps[4].no[0].content).toBe('novo');
    });

    const line = (...ids: string[]): Flow => ({ startId: 's', loose: [], steps: ids.map(id => newStep('text', { content: id, waitForReply: true }, id)) });

    it('pergunta no meio leva o resto para o Sim, e a mensagem de cima deixa de esperar', () => {
        const flow = insertStep(line('a', 'b', 'c'), null, 1, newStep('condition', {}, 'q'));
        expect(flow.steps.map(s => s.id)).toEqual(['a', 'q']);
        expect(flow.steps[1].yes.map(s => s.id)).toEqual(['b', 'c']);
        const { rows } = rowsFromFlow(flow, 'f1');
        expect(rows.find(r => r.id === 'a')!.wait_for_reply).toBe(false);
        expect(rows.find(r => r.id === 'b')!.wait_for_reply).toBe(true);
    });

    it('nada entra depois de uma pergunta', () => {
        const flow = insertStep(line('a'), null, 1, newStep('condition', {}, 'q'));
        expect(insertStep(flow, null, 2, newStep('text', {}, 'z')).steps.map(s => s.id)).toEqual(['a', 'z', 'q']);
    });

    it('move e apaga blocos', () => {
        const flow = line('a', 'b', 'c');
        expect(moveStep(flow, 'c', null, 0).steps.map(s => s.id)).toEqual(['c', 'a', 'b']);
        expect(moveStep(flow, 'a', null, 3).steps.map(s => s.id)).toEqual(['b', 'c', 'a']);
        expect(moveStep(flow, 'a', null, 1)).toBe(flow);
        expect(removeStep(flow, 'b').steps.map(s => s.id)).toEqual(['a', 'c']);
    });
});
