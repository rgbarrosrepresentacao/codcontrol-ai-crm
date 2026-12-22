'use client'
import { useState } from 'react'
import { AlertTriangle, ArrowDown, ArrowUp, Copy, GripVertical, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { AudioField } from './AudioField'
import { MediaField } from './MediaField'
import { FlowList } from './FlowList'
import { STEP_CONFIG } from './step-config'
import { useEditor } from './editor-context'
import { canWait, countSteps, endsList, formatWait, type ListRef, type Step } from './model'

const inputClass = 'w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-800 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40'
const labelClass = 'block text-xs font-semibold text-slate-600 mb-1'

const MAX_WAIT = 23 * 3600
const UNITS = [{ value: 1, label: 'segundos' }, { value: 60, label: 'minutos' }, { value: 3600, label: 'horas' }]
const PRESETS = [10, 30, 60, 600, 3600, 10800]

function DelayField({ step, onChange }: { step: Step; onChange: (patch: Partial<Step>) => void }) {
    const [unit, setUnit] = useState(() => (step.delaySeconds >= 3600 && step.delaySeconds % 3600 === 0 ? 3600 : step.delaySeconds >= 60 && step.delaySeconds % 60 === 0 ? 60 : 1))
    const set = (seconds: number) => onChange({ delaySeconds: Math.max(0, Math.min(MAX_WAIT, Math.round(seconds))) })
    return (
        <div className="space-y-3">
            <div className="flex gap-2">
                <input type="number" min={1} inputMode="numeric" aria-label="Quanto tempo esperar"
                    value={step.delaySeconds ? +(step.delaySeconds / unit).toFixed(2) : ''}
                    onChange={e => set(Number(e.target.value) * unit)} className={cn(inputClass, 'w-28')} />
                <select value={unit} aria-label="Unidade de tempo" className={cn(inputClass, 'w-40')}
                    onChange={e => { const next = Number(e.target.value); setUnit(next); set(Math.max(1, Math.round(step.delaySeconds / unit)) * next) }}>
                    {UNITS.map(u => <option key={u.value} value={u.value}>{u.label}</option>)}
                </select>
            </div>
            <div className="flex flex-wrap gap-1.5">
                {PRESETS.map(seconds => (
                    <button key={seconds} type="button"
                        onClick={() => { setUnit(seconds >= 3600 ? 3600 : seconds >= 60 ? 60 : 1); set(seconds) }}
                        className={cn('rounded-full border px-3 py-1 text-xs font-semibold transition-colors',
                            step.delaySeconds === seconds ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-slate-200 text-slate-600 hover:border-emerald-400')}>
                        {formatWait(seconds)}
                    </button>
                ))}
            </div>
            <p className="text-[11px] text-slate-500">Se o cliente escrever durante a espera, a IA responde. O funil continua no horário (máximo 23 h).</p>
        </div>
    )
}

function ConditionBody({ step }: { step: Step }) {
    const { update, branchOf, setBranch } = useEditor()
    const branch = branchOf(step.id)
    const tabs = [
        { key: 'yes' as const, label: '✅ Se SIM', count: countSteps(step.yes), on: 'bg-emerald-600 text-white' },
        { key: 'no' as const, label: '❌ Se NÃO', count: countSteps(step.no), on: 'bg-rose-600 text-white' },
    ]
    return (
        <div className="space-y-3">
            <div>
                <label className={labelClass}>O que a IA precisa descobrir na resposta</label>
                <input value={step.question} onChange={e => update(step.id, { question: e.target.value })} className={inputClass}
                    placeholder="O cliente quer fazer o pedido?" />
                <p className="mt-1.5 text-[11px] text-slate-500">O funil para aqui e espera. Se o cliente só tirar uma dúvida, a IA responde e continua esperando.</p>
            </div>
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1" role="tablist">
                {tabs.map(tab => (
                    <button key={tab.key} type="button" role="tab" aria-selected={branch === tab.key} onClick={() => setBranch(step.id, tab.key)}
                        className={cn('rounded-lg py-2 text-xs font-bold transition-colors', branch === tab.key ? tab.on : 'text-slate-600 hover:bg-white')}>
                        {tab.label} <span className="opacity-70">({tab.count})</span>
                    </button>
                ))}
            </div>
            <div className={cn('rounded-xl border-2 border-dashed p-3', branch === 'yes' ? 'border-emerald-200 bg-emerald-50/40' : 'border-rose-200 bg-rose-50/40')}>
                <FlowList key={branch} listRef={{ parent: step.id, branch }} />
            </div>
        </div>
    )
}

function StepBody({ step }: { step: Step }) {
    const { update } = useEditor()
    const change = (patch: Partial<Step>) => update(step.id, patch)
    switch (step.type) {
        case 'text':
        case 'end':
            return <textarea value={step.content} onChange={e => change({ content: e.target.value })} rows={3}
                placeholder="Oi! 😊 Que bom que você chamou..." aria-label="Texto da mensagem"
                className={cn(inputClass, 'field-sizing-content min-h-[76px] resize-y')} />
        case 'audio': return <AudioField step={step} onChange={change} />
        case 'image':
        case 'video': return <MediaField step={step} onChange={change} />
        case 'delay': return <DelayField step={step} onChange={change} />
        case 'condition': return <ConditionBody step={step} />
        case 'action':
            return (
                <div className="space-y-3">
                    <div>
                        <label className={labelClass}>Texto</label>
                        <textarea value={step.caption} onChange={e => change({ caption: e.target.value })} rows={2}
                            placeholder="Veja mais aqui 👇" className={cn(inputClass, 'field-sizing-content')} />
                    </div>
                    <div>
                        <label className={labelClass}>Link</label>
                        <input type="url" value={step.content} onChange={e => change({ content: e.target.value })} placeholder="https://" className={inputClass} />
                    </div>
                </div>
            )
        default: return null
    }
}

export function StepCard({ step, listRef, index, list }: { step: Step; listRef: ListRef; index: number; list: Step[] }) {
    const { problems, selected, select, update, move, remove, duplicate, dragging, setDragging } = useEditor()
    const { icon: Icon, label, tile } = STEP_CONFIG[step.type]
    const problem = problems.get(step.id)
    const fixed = endsList(step)
    const next = list[index + 1]
    const action = 'p-1.5 rounded-lg hover:bg-slate-100 hover:text-slate-800 disabled:opacity-30 disabled:hover:bg-transparent'

    return (
        <article id={`bloco-${step.id}`} onFocusCapture={() => select(step.id)} onClick={e => { e.stopPropagation(); select(step.id) }}
            className={cn('group rounded-2xl border bg-white shadow-sm transition-[box-shadow,border-color]',
                selected === step.id ? 'border-emerald-400 shadow-md ring-4 ring-emerald-500/10' : problem ? 'border-amber-300' : 'border-slate-200 hover:shadow-md',
                dragging === step.id && 'opacity-40')}>
            <header draggable={!fixed}
                onDragStart={e => {
                    e.dataTransfer.effectAllowed = 'move'
                    e.dataTransfer.setData('text/plain', step.id)
                    setTimeout(() => setDragging(step.id), 0) // mexer na tela na mesma hora cancela o arrasto
                }}
                onDragEnd={() => setDragging(null)}
                className={cn('flex items-center gap-2.5 px-3.5 pt-3 pb-2.5', !fixed && 'cursor-grab active:cursor-grabbing')}>
                {!fixed && <GripVertical className="hidden md:block w-4 h-4 -ml-1 text-slate-300 shrink-0" />}
                <span className={cn('w-9 h-9 shrink-0 rounded-xl flex items-center justify-center', tile)}><Icon className="w-[18px] h-[18px]" /></span>
                <div className="flex-1 min-w-0">
                    <h3 className="text-sm font-bold text-slate-900 leading-tight">{label}</h3>
                    {problem && <p className="flex items-center gap-1 text-[11px] font-semibold text-amber-600"><AlertTriangle className="w-3 h-3 shrink-0" /> <span className="truncate">{problem}</span></p>}
                </div>
                <div className="flex items-center text-slate-400 md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100 transition-opacity">
                    {!fixed && (
                        <>
                            <button type="button" title="Subir" aria-label="Subir bloco" disabled={index === 0} onClick={() => move(step.id, listRef, index - 1)} className={action}><ArrowUp className="w-4 h-4" /></button>
                            <button type="button" title="Descer" aria-label="Descer bloco" disabled={!next || endsList(next)} onClick={() => move(step.id, listRef, index + 2)} className={action}><ArrowDown className="w-4 h-4" /></button>
                            <button type="button" title="Duplicar" aria-label="Duplicar bloco" onClick={() => duplicate(step, listRef, index)} className={action}><Copy className="w-4 h-4" /></button>
                        </>
                    )}
                    <button type="button" title="Apagar" aria-label="Apagar bloco" onClick={e => { e.stopPropagation(); remove(step) }} className={cn(action, 'hover:!text-rose-600')}><Trash2 className="w-4 h-4" /></button>
                </div>
            </header>
            <div className="px-3.5 pb-3.5">
                <StepBody step={step} />
                {canWait(step.type) && (next?.type === 'condition' ? (
                    <p className="mt-3 text-[11px] font-medium text-slate-500">⏸ A pergunta logo abaixo já espera a resposta.</p>
                ) : (
                    <button type="button" role="switch" aria-checked={step.waitForReply} onClick={() => update(step.id, { waitForReply: !step.waitForReply })}
                        className="mt-3 flex items-center gap-2 text-xs font-medium text-slate-600">
                        <span className={cn('relative h-5 w-9 shrink-0 rounded-full transition-colors', step.waitForReply ? 'bg-emerald-500' : 'bg-slate-300')}>
                            <span className={cn('absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all', step.waitForReply ? 'left-[18px]' : 'left-0.5')} />
                        </span>
                        Esperar o cliente responder antes de continuar
                    </button>
                ))}
            </div>
        </article>
    )
}
