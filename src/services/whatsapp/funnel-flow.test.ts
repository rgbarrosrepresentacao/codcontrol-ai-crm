import { describe, it, expect } from 'vitest';
import { describeStep, funnelSummaryFrom, linkMessage, nextStepId, quickReplyKind, recordingDelayMs, waitSeconds, type FlowStep } from './funnel-flow';

const steps: FlowStep[] = ['start', 'a', 'cond', 'yes', 'no'].map((id, i) => ({ id, order_index: i }));
const edges = [
    { source_node_id: 'start', target_node_id: 'a', source_handle: 'default' },
    { source_node_id: 'a', target_node_id: 'cond', source_handle: 'default' },
    { source_node_id: 'cond', target_node_id: 'yes', source_handle: 'yes' },
    { source_node_id: 'cond', target_node_id: 'no', source_handle: 'no' },
];

describe('nextStepId', () => {
    it('segue as ligações e os caminhos Sim/Não', () => {
        expect(nextStepId(steps, edges, 'start')).toBe('a');
        expect(nextStepId(steps, edges, 'cond', 'yes')).toBe('yes');
        expect(nextStepId(steps, edges, 'cond', 'no')).toBe('no');
    });
    it('o fim do caminho Sim não cai no caminho Não', () => {
        expect(nextStepId(steps, edges, 'yes')).toBeNull();
    });
    it('caminho sem ligação não pega o outro', () => {
        expect(nextStepId(steps, edges.slice(0, 3), 'cond', 'no')).toBeNull();
    });
    it('funil antigo sem ligações segue a ordem', () => {
        expect(nextStepId(steps, [], 'start')).toBe('a');
        expect(nextStepId(steps, [], 'no')).toBeNull();
    });
});

describe('quickReplyKind', () => {
    it.each([['Sim', 'seguir'], ['pode mandar 😊', 'seguir'], ['👍', 'seguir'], ['quero comprar', 'comprar'], ['como faço pra pedir?', 'comprar'], ['65010-000', 'comprar']])('%s → %s', (text, kind) => {
        expect(quickReplyKind(text)).toBe(kind);
    });
    it.each(['quanto custa?', 'não quero comprar agora', 'entrega em Imperatriz?'])('%s → precisa de IA', text => {
        expect(quickReplyKind(text)).toBeNull();
    });
});

describe('conteúdo e tempos', () => {
    it('espera tem limite e nunca fica negativa', () => {
        expect(waitSeconds({ id: 'x', delay_seconds: -5 })).toBe(0);
        expect(waitSeconds({ id: 'x', delay_seconds: 999999 })).toBe(23 * 3600);
    });
    it('gravando fica entre 2 e 12 segundos', () => {
        expect(recordingDelayMs(0.5)).toBe(2000);
        expect(recordingDelayMs(60)).toBe(12000);
    });
    it('link vai junto com o texto', () => {
        expect(linkMessage({ id: 'x', content: 'https://loja.com/p', node_data: { caption: 'Compre aqui:' } })).toBe('Compre aqui:\nhttps://loja.com/p');
    });
    it('a IA fica sabendo o que o áudio disse', () => {
        expect(describeStep({ id: 'x', node_type: 'audio', content: 'https://a/b.ogg', node_data: { transcript: 'Entregamos em 2 dias' } })).toBe('[Áudio] Entregamos em 2 dias');
        const summary = funnelSummaryFrom([{ node_type: 'audio', action_executed: '[Áudio] Entregamos em 2 dias' }, { node_type: 'image', action_executed: 'https://a/b.jpg', customer_response: 'quanto é?' }]);
        expect(summary).toContain('Entregamos em 2 dias');
        expect(summary).toContain('Recebeu uma foto');
        expect(summary).not.toContain('https://');
    });
});

describe('pickFunnel', () => {
    const all = { id: 'todos', instance_id: null };
    const a = { id: 'a', instance_id: 'A' };

    it('o funil do número ganha do funil de todos', () => {
        expect(pickFunnel([all, a], 'A')).toBe(a);
    });
    it('funil de outro número não dispara', () => {
        expect(pickFunnel([a], 'B')).toBeNull();
        expect(pickFunnel([a, all], 'B')).toBe(all);
    });
    it('sem funil, nada', () => {
        expect(pickFunnel(null, 'A')).toBeNull();
    });
});

import { pickFunnel } from './funnel-flow';
