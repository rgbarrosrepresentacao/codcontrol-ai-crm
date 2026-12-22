'use client'
import { useEffect, useRef, useState } from 'react'
import { CheckCheck, Mic, Play, RotateCcw, Square, Store } from 'lucide-react'
import { cn } from '@/lib/utils'
import { VoicePlayer } from './VoicePlayer'
import { useEditor } from './editor-context'
import { advance, answer, fullConversation, startSimulation, type Answer, type PreviewItem, type Simulation } from './preview'
import type { Step } from './model'

const clock = (i: number) => { const total = 9 * 60 + 41 + Math.floor(i / 2); return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}` }

function StoreBubble({ step }: { step: Step }) {
    const empty = (text: string) => <p className="italic text-slate-400">{text}</p>
    switch (step.type) {
        case 'audio':
            return step.content
                ? <VoicePlayer key={step.content} src={step.content} seconds={step.seconds} className="w-52" />
                : <div className="flex w-52 items-center gap-2 text-slate-400"><Mic className="w-4 h-4" /> <span className="italic">Áudio ainda não gravado</span></div>
        case 'image':
        case 'video':
            return (
                <div className="w-52">
                    {!step.content ? <div className="flex h-28 items-center justify-center rounded-lg bg-slate-100 text-xs italic text-slate-400">{step.type === 'image' ? 'Falta a foto' : 'Falta o vídeo'}</div>
                        : step.type === 'image'
                            // eslint-disable-next-line @next/next/no-img-element
                            ? <img src={step.content} alt="" className="max-h-56 w-full rounded-lg object-cover" />
                            : <video src={step.content} controls preload="metadata" className="max-h-56 w-full rounded-lg bg-black" />}
                    {step.caption && <p className="mt-1 whitespace-pre-wrap break-words">{step.caption}</p>}
                </div>
            )
        case 'action':
            return step.content || step.caption
                ? <p className="whitespace-pre-wrap break-words">{step.caption}{step.caption && step.content ? '\n' : ''}<span className="text-sky-600 underline break-all">{step.content}</span></p>
                : empty('Falta o link')
        default:
            return step.content ? <p className="whitespace-pre-wrap break-words">{step.content}</p> : empty('Escreva a mensagem')
    }
}

function Bubble({ item, index, selected, onPick }: { item: PreviewItem; index: number; selected: boolean; onPick: (id: string) => void }) {
    if (item.kind === 'note') return (
        <div className="flex justify-center py-0.5">
            <span className="rounded-lg bg-white/80 px-2.5 py-1 text-[10.5px] font-medium text-slate-500 shadow-sm">{item.text}</span>
        </div>
    )
    const mine = item.kind === 'client'
    const time = <span className="ml-2 mt-0.5 flex items-center justify-end gap-0.5 text-[9.5px] text-slate-400">{clock(index)}{mine && <CheckCheck className="w-3 h-3 text-sky-500" />}</span>
    const base = 'max-w-[86%] rounded-2xl px-2.5 py-1.5 text-[12.5px] leading-snug text-slate-800 shadow-[0_1px_1px_rgba(0,0,0,0.08)]'
    return (
        <div className={cn('flex animate-in fade-in slide-in-from-bottom-2', mine ? 'justify-end' : 'justify-start')}>
            {item.kind === 'store' ? (
                <div data-step={item.step.id} onClick={() => onPick(item.step.id)}
                    className={cn(base, 'cursor-pointer rounded-tl-sm bg-white', selected && 'ring-2 ring-emerald-500')}>
                    <StoreBubble step={item.step} />
                    {time}
                </div>
            ) : (
                <div className={cn(base, mine ? 'rounded-tr-sm bg-[#D9FDD3]' : 'rounded-tl-sm border border-dashed border-violet-300 bg-violet-50 text-violet-800')}>
                    <p>{item.text}</p>
                    {time}
                </div>
            )}
        </div>
    )
}

const chip = 'rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm hover:border-emerald-400'

/** O celular do cliente: mostra a conversa e deixa testar respondendo como ele. */
export function PhonePreview({ name }: { name: string }) {
    const { flow, selected, select, branchOf, setBranch } = useEditor()
    const [sim, setSim] = useState<Simulation | null>(null)
    const chat = useRef<HTMLDivElement>(null)
    const items = sim ? sim.items : fullConversation(flow, branchOf)

    const next = sim?.status === 'playing' ? sim.queue[0] : undefined
    const typing = sim?.status === 'answering' ? 'digitando…'
        : next && next.type !== 'delay' && next.type !== 'condition' ? (next.type === 'audio' ? 'gravando áudio…' : 'digitando…') : null

    useEffect(() => {
        if (!sim || (sim.status !== 'playing' && sim.status !== 'answering')) return
        const step = sim.queue[0]
        const pause = sim.status === 'answering' ? 1400 : !step ? 500 : step.type === 'delay' ? 900 : step.type === 'condition' ? 250 : 1400
        const timer = setTimeout(() => setSim(current => current && advance(current)), pause)
        return () => clearTimeout(timer)
    }, [sim])

    // A simulação rola sozinha; editando, a prévia acompanha o bloco escolhido.
    useEffect(() => {
        const box = chat.current
        if (box && sim) box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' })
    }, [sim, typing])
    const simulating = !!sim
    useEffect(() => {
        const box = chat.current
        if (!box || simulating || !selected) return
        const bubble = box.querySelector<HTMLElement>(`[data-step="${selected}"]`)
        if (bubble) box.scrollTo({ top: bubble.offsetTop - box.clientHeight / 3, behavior: 'smooth' })
    }, [selected, simulating])

    const pick = (id: string) => {
        select(id)
        document.getElementById(`bloco-${id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    }
    const reply = (choice: Answer) => {
        if (!sim) return
        if (sim.question && (choice === 'yes' || choice === 'no')) setBranch(sim.question.id, choice)
        setSim(answer(sim, choice))
    }

    return (
        <div className="flex h-full min-h-0 w-full flex-col items-center gap-3">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Como o cliente vê</p>
            <div className="flex min-h-0 w-full max-w-[320px] flex-1 flex-col overflow-hidden rounded-[2.4rem] border-[9px] border-slate-900 bg-[#EFEAE2] shadow-2xl max-h-[680px]">
                <div className="flex items-center gap-2.5 bg-[#075E54] px-3 py-2.5 text-white">
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/20"><Store className="w-4 h-4" /></span>
                    <div className="min-w-0">
                        <p className="truncate text-sm font-semibold leading-tight">{name || 'Sua loja'}</p>
                        <p className={cn('text-[11px] leading-tight', typing ? 'font-semibold text-emerald-300' : 'text-emerald-100/80')}>{typing ?? 'online'}</p>
                    </div>
                </div>
                <div ref={chat} className="relative flex-1 space-y-1.5 overflow-y-auto px-2.5 py-3"
                    style={{ backgroundImage: 'radial-gradient(rgba(0,0,0,0.05) 1px, transparent 1px)', backgroundSize: '14px 14px' }}>
                    {items.map((item, i) => <Bubble key={`${item.kind}-${item.key}-${i}`} item={item} index={i} selected={item.kind === 'store' && item.step.id === selected} onPick={pick} />)}
                    {typing && (
                        <div className="flex w-fit gap-1 rounded-2xl rounded-tl-sm bg-white px-3 py-2.5 shadow-sm">
                            {[0, 150, 300].map(d => <span key={d} className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400" style={{ animationDelay: `${d}ms` }} />)}
                        </div>
                    )}
                </div>
                <div className="flex min-h-[52px] flex-wrap items-center justify-center gap-1.5 border-t border-black/5 bg-[#F0F2F5] px-2 py-2">
                    {!sim && (
                        <button type="button" onClick={() => setSim(startSimulation(flow))} disabled={!flow.steps.length}
                            className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-40">
                            <Play className="w-3.5 h-3.5 fill-current" /> Simular a conversa
                        </button>
                    )}
                    {sim?.status === 'reply' && (
                        <>
                            <button type="button" className={chip} onClick={() => reply('ok')}>👍 Ok</button>
                            <button type="button" className={chip} onClick={() => reply('doubt')}>🤔 Dúvida</button>
                            <button type="button" className={chip} onClick={() => reply('buy')}>🛒 Comprar</button>
                        </>
                    )}
                    {sim?.status === 'condition' && (
                        <>
                            <button type="button" className={chip} onClick={() => reply('yes')}>✅ Sim</button>
                            <button type="button" className={chip} onClick={() => reply('no')}>❌ Não</button>
                            <button type="button" className={chip} onClick={() => reply('doubt')}>🤔 Dúvida</button>
                        </>
                    )}
                    {sim && sim.status !== 'reply' && sim.status !== 'condition' && sim.status !== 'done' && (
                        <button type="button" className={cn(chip, 'inline-flex items-center gap-1')} onClick={() => setSim(null)}><Square className="w-3 h-3" /> Parar</button>
                    )}
                    {sim && (sim.status === 'done' || sim.status === 'reply' || sim.status === 'condition') && (
                        <button type="button" aria-label="Sair da simulação" title="Sair da simulação" className={cn(chip, 'inline-flex items-center gap-1')} onClick={() => setSim(null)}>
                            <RotateCcw className="w-3 h-3" /> {sim.status === 'done' ? 'Voltar' : ''}
                        </button>
                    )}
                </div>
            </div>
            <p className="max-w-[300px] text-center text-[11px] text-slate-400">Na simulação você responde como se fosse o cliente. Nada é enviado.</p>
        </div>
    )
}
