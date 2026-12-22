import { describe, it, expect } from 'vitest'
import { newStep, type Flow } from './model'
import { advance, answer, fullConversation, startSimulation, type Simulation } from './preview'

const flow: Flow = {
    startId: 's', loose: [], steps: [
        newStep('text', { content: 'oi', waitForReply: true }, 'a'),
        newStep('text', { content: 'preço' }, 'b'),
        newStep('condition', { yes: [newStep('text', { content: 'cep' }, 'y')], no: [] }, 'q'),
    ],
}

const run = (sim: Simulation) => { for (let i = 0; i < 20 && (sim.status === 'playing' || sim.status === 'answering'); i++) sim = advance(sim); return sim }

describe('prévia do funil', () => {
    it('para quando espera a cliente e quando pergunta', () => {
        let sim = run(startSimulation(flow))
        expect(sim.status).toBe('reply')
        sim = run(answer(sim, 'doubt'))
        expect(sim.status).toBe('condition')
        sim = run(answer(sim, 'doubt'))
        expect(sim.status).toBe('condition')
        sim = run(answer(sim, 'yes'))
        expect(sim.status).toBe('done')
        expect(sim.items.filter(i => i.kind === 'store').map(i => i.key)).toEqual(['a', 'b', 'y'])
    })

    it('quem quer comprar vai direto para a IA', () => {
        const sim = run(answer(run(startSimulation(flow)), 'buy'))
        expect(sim.status).toBe('done')
        expect(sim.items.filter(i => i.kind === 'store')).toHaveLength(1)
    })

    it('mostra o caminho escolhido na conversa inteira', () => {
        expect(fullConversation(flow, () => 'yes').filter(i => i.kind === 'store').map(i => i.key)).toEqual(['a', 'b', 'y'])
        expect(fullConversation(flow, () => 'no').filter(i => i.kind === 'store').map(i => i.key)).toEqual(['a', 'b'])
    })
})
