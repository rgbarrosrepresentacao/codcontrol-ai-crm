/**
 * A conversa como o cliente vê, e a simulação passo a passo (mesmas regras do motor:
 * quando espera, quando a pergunta escolhe o caminho e quando a IA assume).
 */
import { formatWait, type Flow, type Step } from './model'

export type PreviewItem =
    | { kind: 'store'; key: string; step: Step }
    | { kind: 'client' | 'ai' | 'note'; key: string; text: string }

export interface Simulation {
    items: PreviewItem[]
    queue: Step[]
    status: 'playing' | 'reply' | 'condition' | 'answering' | 'done'
    question: Step | null
    /** Para onde voltar depois que a IA responder uma dúvida. */
    after: 'playing' | 'condition' | 'done'
}

type Choose = (conditionId: string) => 'yes' | 'no'

const END_NOTE: PreviewItem = { kind: 'note', key: 'fim', text: '🤖 Daqui em diante a IA conversa' }
const FIRST: PreviewItem = { kind: 'client', key: 'oi', text: 'Oi! Vi o anúncio 👀' }
const waitNote = (step: Step): PreviewItem => ({ kind: 'note', key: step.id, text: `⏱ ${formatWait(step.delaySeconds)} depois` })
const waits = (step: Step, next: Step | undefined) => step.waitForReply && step.type !== 'end' && next?.type !== 'condition'

/** A conversa inteira de uma vez, pelo caminho escolhido em cada pergunta. */
export function fullConversation(flow: Flow, choose: Choose): PreviewItem[] {
    const items: PreviewItem[] = [FIRST]
    const walk = (list: Step[]) => {
        for (let i = 0; i < list.length; i++) {
            const step = list[i]
            if (step.type === 'delay') items.push(waitNote(step))
            else if (step.type === 'condition') {
                const branch = choose(step.id)
                items.push({ kind: 'client', key: `${step.id}-r`, text: branch === 'yes' ? 'Sim, quero! 😍' : 'Agora não 🙁' })
                walk(step[branch])
            } else {
                items.push({ kind: 'store', key: step.id, step })
                if (waits(step, list[i + 1])) items.push({ kind: 'client', key: `${step.id}-r`, text: 'Ok 👍' })
            }
        }
    }
    walk(flow.steps)
    items.push(END_NOTE)
    return items
}

export function startSimulation(flow: Flow): Simulation {
    return { items: [FIRST], queue: flow.steps, status: 'playing', question: null, after: 'playing' }
}

/** O que acontece sozinho depois de um tempinho. */
export function advance(sim: Simulation): Simulation {
    if (sim.status === 'answering') {
        const text = sim.after === 'condition' ? '🤖 A IA responde a dúvida e volta à pergunta.' : sim.after === 'done'
            ? '🤖 A IA fecha o pedido: pede o CEP e os dados de entrega.'
            : '🤖 A IA responde a dúvida com as informações do seu produto.'
        return { ...sim, status: sim.after, items: [...sim.items, { kind: 'ai', key: `ia-${sim.items.length}`, text }] }
    }
    if (sim.status !== 'playing') return sim
    const [step, ...rest] = sim.queue
    if (!step) return { ...sim, status: 'done', items: [...sim.items, END_NOTE] }
    if (step.type === 'condition') return { ...sim, status: 'condition', question: step, queue: [] }
    if (step.type === 'delay') return { ...sim, queue: rest, items: [...sim.items, waitNote(step)] }
    return {
        ...sim,
        queue: step.type === 'end' ? [] : rest,
        items: [...sim.items, { kind: 'store', key: step.id, step }],
        status: waits(step, rest[0]) ? 'reply' : 'playing',
    }
}

export type Answer = 'ok' | 'yes' | 'no' | 'doubt' | 'buy'

export function answer(sim: Simulation, choice: Answer): Simulation {
    if (sim.status !== 'reply' && sim.status !== 'condition') return sim
    const said = (text: string): PreviewItem[] => [...sim.items, { kind: 'client', key: `c-${sim.items.length}`, text }]
    if (choice === 'doubt') return { ...sim, items: said('Tem garantia? 🤔'), status: 'answering', after: sim.status === 'condition' ? 'condition' : 'playing' }
    if (choice === 'buy') return { ...sim, items: said('Quero comprar! 🛒'), queue: [], status: 'answering', after: 'done' }
    if ((choice === 'yes' || choice === 'no') && sim.question) {
        return { ...sim, items: said(choice === 'yes' ? 'Sim, quero! 😍' : 'Agora não 🙁'), queue: sim.question[choice], question: null, status: 'playing' }
    }
    return { ...sim, items: said('Ok 👍'), status: 'playing' }
}
