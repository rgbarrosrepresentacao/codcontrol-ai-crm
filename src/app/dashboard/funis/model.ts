/**
 * O funil como o editor enxerga: uma lista de cima para baixo, com os caminhos
 * Sim/Não dentro da pergunta. Converte de/para o formato salvo (blocos + ligações).
 */
import { nextStepId, stepCaption, stepContent, stepType, waitSeconds, type FlowEdge, type FlowStep } from '@/services/whatsapp/funnel-flow';

export type StepType = 'text' | 'audio' | 'image' | 'video' | 'delay' | 'condition' | 'action' | 'end';

export interface Step {
    id: string;
    type: StepType;
    content: string;
    caption: string;
    delaySeconds: number;
    waitForReply: boolean;
    question: string;
    transcript: string;
    /** Duração do áudio em segundos. */
    seconds: number;
    yes: Step[];
    no: Step[];
    /** Demais dados do bloco, preservados. */
    data: Record<string, unknown>;
}

export interface Flow {
    startId: string;
    steps: Step[];
    /** Blocos sem ligação: não são enviados. */
    loose: Step[];
}

export interface StepRow extends FlowStep {
    funnel_id: string;
    node_type: string;
    type: string;
    content: string;
    delay_seconds: number;
    wait_for_reply: boolean;
    node_data: Record<string, unknown>;
    order_index: number;
    pos_x: number;
    pos_y: number;
}

export interface EdgeRow extends FlowEdge {
    funnel_id: string;
    source_handle: string;
}

const uuid = () => crypto.randomUUID();

export const canWait = (type: StepType) => ['text', 'audio', 'image', 'video', 'action'].includes(type);

export function newStep(type: StepType, patch: Partial<Step> = {}, id = uuid()): Step {
    return {
        id, type,
        content: '', caption: '',
        delaySeconds: type === 'delay' ? 30 : 0,
        waitForReply: false,
        question: type === 'condition' ? 'O cliente quer fazer o pedido?' : '',
        transcript: '', seconds: 0,
        yes: [], no: [], data: {},
        ...patch,
    };
}

function toStep(row: FlowStep, id: string): Step {
    const data = { ...(row.node_data || {}) } as Record<string, unknown>;
    const type = stepType(row) as StepType;
    const text = (key: string) => (typeof data[key] === 'string' ? data[key] as string : '');
    const step = newStep(type, {
        content: type === 'condition' ? '' : stepContent(row),
        caption: stepCaption(row),
        delaySeconds: type === 'delay' ? (waitSeconds(row) || 5) : 0,
        waitForReply: !!row.wait_for_reply,
        question: text('condition_label') || (type === 'condition' ? 'O cliente demonstrou interesse?' : ''),
        transcript: text('transcript'),
        seconds: Number(data.duration_seconds) || 0,
    }, id);
    for (const key of ['content', 'url', 'caption', 'wait_for_reply', 'delay_seconds', 'condition_label', 'transcript', 'duration_seconds']) delete data[key];
    step.data = data;
    return step;
}

export function flowFromRows(rows: FlowStep[], edges: FlowEdge[], makeId: () => string = uuid): Flow {
    const byId = new Map(rows.map(r => [r.id, r]));
    const used = new Set<string>();
    const walk = (from: string | null, ancestors: Set<string>): Step[] => {
        const list: Step[] = [];
        const path = new Set(ancestors);
        let current = from;
        while (current && !path.has(current)) {
            path.add(current);
            const row = byId.get(current);
            if (!row) break;
            // Bloco que aparece em dois caminhos vira uma cópia (mesmo comportamento).
            const step = toStep(row, used.has(row.id) ? makeId() : row.id);
            used.add(row.id);
            list.push(step);
            if (step.type === 'condition') {
                step.yes = walk(nextStepId(rows, edges, current, 'yes'), path);
                step.no = walk(nextStepId(rows, edges, current, 'no'), path);
                break;
            }
            current = nextStepId(rows, edges, current);
        }
        return list;
    };

    const start = rows.find(r => stepType(r) === 'start');
    if (start) used.add(start.id);
    const steps = start
        ? walk(nextStepId(rows, edges, start.id), new Set([start.id]))
        : walk(rows[0]?.id ?? null, new Set());
    const loose = rows.filter(r => !used.has(r.id) && stepType(r) !== 'start').map(r => toStep(r, r.id));
    return { startId: start?.id ?? makeId(), steps, loose };
}

export function rowsFromFlow(flow: Flow, funnelId: string): { rows: StepRow[]; edges: EdgeRow[] } {
    const rows: StepRow[] = [];
    const edges: EdgeRow[] = [];
    const row = (step: Step, orderIndex: number, column: number, depth: number, next?: Step): StepRow => {
        const media = step.type === 'audio' || step.type === 'image' || step.type === 'video' || step.type === 'action';
        const waits = canWait(step.type) && step.waitForReply && next?.type !== 'condition';
        const data: Record<string, unknown> = { ...step.data };
        if (step.type !== 'condition') data.content = step.content;
        if (media) data.url = step.content;
        if (step.caption) data.caption = step.caption;
        if (waits) data.wait_for_reply = true;
        if (step.type === 'delay') data.delay_seconds = step.delaySeconds;
        if (step.type === 'condition') data.condition_label = step.question;
        if (step.transcript) data.transcript = step.transcript;
        if (step.seconds) data.duration_seconds = Math.round(step.seconds * 10) / 10;
        return {
            id: step.id,
            funnel_id: funnelId,
            node_type: step.type,
            type: ['text', 'audio', 'image', 'video'].includes(step.type) ? step.type : 'text',
            content: step.type === 'condition' ? '' : step.content,
            delay_seconds: step.type === 'delay' ? step.delaySeconds : 0,
            wait_for_reply: waits,
            node_data: data,
            order_index: orderIndex,
            pos_x: column * 280,
            pos_y: depth * 160,
        };
    };

    let index = 0;
    rows.push({ ...row(newStep('text', {}, flow.startId), index, 0, 0), node_type: 'start', node_data: {} });
    const place = (list: Step[], from: string, handle: string, column: number, depth: number) => {
        let previous = from;
        let via = handle;
        list.forEach((step, i) => {
            rows.push(row(step, ++index, column, depth + i, list[i + 1]));
            edges.push({ funnel_id: funnelId, source_node_id: previous, target_node_id: step.id, source_handle: via });
            previous = step.id;
            via = 'default';
            if (step.type === 'condition') {
                place(step.yes, step.id, 'yes', column - 1, depth + i + 1);
                place(step.no, step.id, 'no', column + 1, depth + i + 1);
            }
        });
    };
    place(flow.steps, flow.startId, 'default', 0, 1);
    // Soltos ficam guardados longe na ordem, para nunca entrarem na sequência sozinhos.
    flow.loose.forEach((step, i) => rows.push(row(step, 1000 + i * 2, 3, i)));
    return { rows, edges };
}

// ── Mudanças no funil (sempre por id, para servir a tarefas demoradas como upload) ──

export function updateStep(flow: Flow, id: string, patch: Partial<Step>): Flow {
    const apply = (list: Step[]): Step[] => list.map(s =>
        s.id === id ? { ...s, ...patch } : (s.type === 'condition' ? { ...s, yes: apply(s.yes), no: apply(s.no) } : s));
    return { ...flow, steps: apply(flow.steps), loose: apply(flow.loose) };
}

/** Onde um bloco está: null é o caminho principal; senão, o Sim ou o Não de uma pergunta. */
export type ListRef = { parent: string; branch: 'yes' | 'no' } | null;

/** Depois de uma pergunta (ou da mensagem final) não vem mais nada na mesma lista. */
export const endsList = (step: Step | undefined) => step?.type === 'condition' || step?.type === 'end';

export function getList(flow: Flow, ref: ListRef): Step[] {
    if (!ref) return flow.steps;
    return findStep(flow.steps, ref.parent)?.[ref.branch] ?? [];
}

const setList = (flow: Flow, ref: ListRef, list: Step[]): Flow =>
    ref ? updateStep(flow, ref.parent, ref.branch === 'yes' ? { yes: list } : { no: list }) : { ...flow, steps: list };

export function locate(flow: Flow, id: string): { ref: ListRef; index: number } | null {
    const search = (list: Step[], ref: ListRef): { ref: ListRef; index: number } | null => {
        for (let i = 0; i < list.length; i++) {
            const step = list[i];
            if (step.id === id) return { ref, index: i };
            if (step.type !== 'condition') continue;
            const inner = search(step.yes, { parent: step.id, branch: 'yes' }) || search(step.no, { parent: step.id, branch: 'no' });
            if (inner) return inner;
        }
        return null;
    };
    return search(flow.steps, null);
}

/** Uma pergunta nova no meio da lista leva o que vinha depois para o caminho do Sim. */
export function insertStep(flow: Flow, ref: ListRef, index: number, step: Step): Flow {
    const list = getList(flow, ref);
    let at = Math.max(0, Math.min(index, list.length));
    if (endsList(list[at - 1])) at -= 1;
    const next = step.type === 'condition'
        ? [...list.slice(0, at), { ...step, yes: [...step.yes, ...list.slice(at)] }]
        : [...list.slice(0, at), step, ...list.slice(at)];
    return setList(flow, ref, next);
}

export function removeStep(flow: Flow, id: string): Flow {
    const at = locate(flow, id);
    if (!at) return { ...flow, loose: flow.loose.filter(s => s.id !== id) };
    return setList(flow, at.ref, getList(flow, at.ref).filter(s => s.id !== id));
}

/** Leva um bloco para outra posição. Pergunta e mensagem final não se movem. */
export function moveStep(flow: Flow, id: string, ref: ListRef, index: number): Flow {
    const from = locate(flow, id);
    const step = from ? getList(flow, from.ref)[from.index] : null;
    if (!from || !step || endsList(step)) return flow;
    const sameList = from.ref?.parent === ref?.parent && from.ref?.branch === ref?.branch;
    if (sameList && (index === from.index || index === from.index + 1)) return flow;
    return insertStep(removeStep(flow, id), ref, sameList && from.index < index ? index - 1 : index, step);
}

export function copyStep(step: Step): Step {
    return { ...step, id: uuid(), data: { ...step.data }, yes: step.yes.map(copyStep), no: step.no.map(copyStep) };
}

export function findStep(list: Step[], id: string): Step | null {
    for (const step of list) {
        if (step.id === id) return step;
        const inner = step.type === 'condition' ? findStep(step.yes, id) || findStep(step.no, id) : null;
        if (inner) return inner;
    }
    return null;
}

export function countSteps(list: Step[]): number {
    return list.reduce((n, s) => n + 1 + countSteps(s.yes) + countSteps(s.no), 0);
}

// ── O que falta para o funil poder ser ligado ──

const BLANK = /\[[^\]\n]{2,}\]/;
export const BLANK_PROBLEM = 'Complete o trecho entre [colchetes]';

export function stepProblem(step: Step): string | null {
    const blank = BLANK_PROBLEM;
    switch (step.type) {
        case 'text':
        case 'end':
            if (!step.content.trim()) return step.type === 'end' ? null : 'Escreva a mensagem';
            return BLANK.test(step.content) ? blank : null;
        case 'audio': return step.content ? null : 'Grave ou envie o áudio';
        case 'image': return !step.content ? 'Envie a foto' : BLANK.test(step.caption) ? blank : null;
        case 'video': return !step.content ? 'Envie o vídeo' : BLANK.test(step.caption) ? blank : null;
        case 'action': return !step.content.trim() ? 'Cole o link' : BLANK.test(step.caption) ? blank : null;
        case 'delay': return step.delaySeconds > 0 ? null : 'Escolha o tempo';
        case 'condition':
            if (!step.question.trim()) return 'Escreva a pergunta';
            return step.yes.length || step.no.length ? null : 'Coloque uma mensagem no Sim ou no Não';
        default: return null;
    }
}

export function flowProblems(flow: Flow): { id: string; message: string }[] {
    const found: { id: string; message: string }[] = [];
    const visit = (list: Step[]) => list.forEach((step, i) => {
        let message = stepProblem(step);
        if (step.type === 'condition' && !message) {
            if (i === 0) message = 'Coloque antes uma mensagem fazendo a pergunta';
            else if (list[i - 1].type === 'delay') message = 'Tire a Espera de cima: a pergunta já espera a resposta';
        }
        if (message) found.push({ id: step.id, message });
        if (step.type === 'condition') { visit(step.yes); visit(step.no); }
    });
    visit(flow.steps);
    if (!flow.steps.length) found.push({ id: '', message: 'O funil está vazio' });
    return found;
}

export function formatWait(seconds: number): string {
    if (seconds >= 3600) {
        const hours = seconds / 3600;
        return Number.isInteger(hours) ? `${hours} h` : `${Math.floor(hours)} h ${Math.round((seconds % 3600) / 60)} min`;
    }
    if (seconds >= 60) return seconds % 60 ? `${Math.floor(seconds / 60)} min ${seconds % 60} s` : `${seconds / 60} min`;
    return `${seconds} s`;
}

// ── Modelos prontos (os [colchetes] o dono completa; nada de preço ou prazo inventado) ──

export interface Template {
    key: string;
    title: string;
    description: string;
    emoji: string;
    build: () => Step[];
}

const say = (content: string, waitForReply = false) => newStep('text', { content, waitForReply });
const record = (hint: string) => newStep('audio', { data: { hint } });

export const TEMPLATES: Template[] = [
    {
        key: 'entrega', emoji: '🚚', title: 'Receba e pague na entrega',
        description: 'Cumprimenta, explica em áudio, mostra a foto, fala o preço e separa quem quer comprar.',
        build: () => [
            say('Oi! 😊 Que bom que você chamou. Posso te mostrar como funciona?', true),
            record('Em até 30 segundos: o que o produto resolve e para quem é.'),
            newStep('image', { caption: 'Olha ele aí 👆', data: { hint: 'Uma foto clara do produto.' } }),
            say('O valor é [PREÇO] e você só paga quando receber em casa. 🚚 Quer fazer o pedido?'),
            newStep('condition', {
                yes: [say('Perfeito! 🙌 Me manda o seu CEP para eu ver se entregamos aí?')],
                no: [say('Sem problema! Me conta: o que te deixou em dúvida? 😉')],
            }),
        ],
    },
    {
        key: 'video', emoji: '🎬', title: 'Apresentação em vídeo',
        description: 'Um vídeo curto do produto e uma pergunta no final para a conversa continuar.',
        build: () => [
            say('Oi! 😊 Olha só esse vídeo rapidinho:'),
            newStep('video', { data: { hint: 'Até 1 minuto, mostrando o produto em uso.' } }),
            say('O que achou? Ficou alguma dúvida?', true),
        ],
    },
    {
        key: 'boasvindas', emoji: '👋', title: 'Boas-vindas com a sua voz',
        description: 'Um oi, um áudio seu e a pergunta de como ajudar. Simples e humano.',
        build: () => [
            say('Oi! 👋 Que bom te ver aqui na [NOME DA LOJA]!'),
            record('Se apresente como se estivesse falando com um conhecido.'),
            say('Como posso te ajudar hoje?', true),
        ],
    },
    {
        key: 'zero', emoji: '✨', title: 'Começar do zero',
        description: 'Uma folha em branco para montar do seu jeito.',
        build: () => [],
    },
];
