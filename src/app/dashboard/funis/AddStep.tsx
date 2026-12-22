'use client'
import { useEffect, useRef, useState } from 'react'
import { Plus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { ADD_ORDER, STEP_CONFIG } from './step-config'
import { useEditor } from './editor-context'
import type { ListRef, StepType } from './model'

export function StepMenu({ onPick }: { onPick: (type: StepType) => void }) {
    return (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {ADD_ORDER.map(type => {
                const { icon: Icon, label, hint, tile } = STEP_CONFIG[type]
                return (
                    <button key={type} type="button" onClick={() => onPick(type)}
                        className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-white p-2.5 text-left hover:border-emerald-400 hover:bg-emerald-50/60 transition-colors">
                        <span className={cn('w-8 h-8 shrink-0 rounded-lg flex items-center justify-center', tile)}><Icon className="w-4 h-4" /></span>
                        <span className="min-w-0">
                            <span className="block text-[13px] font-semibold text-slate-800">{label}</span>
                            <span className="block text-[11px] leading-snug text-slate-500">{hint}</span>
                        </span>
                    </button>
                )
            })}
        </div>
    )
}

/** O "+" entre dois blocos. Enquanto um bloco é arrastado, vira lugar de soltar. */
export function AddStep({ listRef, index }: { listRef: ListRef; index: number }) {
    const { add, dragging, move } = useEditor()
    const [open, setOpen] = useState(false)
    const [over, setOver] = useState(false)
    const box = useRef<HTMLDivElement>(null)

    useEffect(() => {
        if (!open) return
        const outside = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
        const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
        document.addEventListener('mousedown', outside)
        document.addEventListener('keydown', escape)
        return () => {
            document.removeEventListener('mousedown', outside)
            document.removeEventListener('keydown', escape)
        }
    }, [open])

    if (dragging) return (
        <div onDragOver={e => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
            onDrop={e => { e.preventDefault(); setOver(false); move(dragging, listRef, index) }}
            className={cn('my-1.5 h-10 rounded-xl border-2 border-dashed flex items-center justify-center text-xs font-semibold transition-colors',
                over ? 'border-emerald-500 bg-emerald-50 text-emerald-700' : 'border-slate-300 text-slate-400')}>
            Soltar aqui
        </div>
    )

    return (
        <div ref={box} className="relative flex flex-col items-center">
            <span className="w-0.5 h-3 bg-slate-200" />
            <button type="button" onClick={() => setOpen(v => !v)} aria-label="Adicionar bloco aqui" aria-expanded={open}
                className={cn('w-7 h-7 rounded-full border flex items-center justify-center shadow-sm transition-all',
                    open ? 'bg-slate-900 border-slate-900 text-white rotate-45'
                        : 'bg-white border-slate-300 text-slate-500 hover:border-emerald-500 hover:text-white hover:bg-emerald-500 hover:scale-110')}>
                <Plus className="w-4 h-4" />
            </button>
            <span className="w-0.5 h-3 bg-slate-200" />
            {open && (
                <div className="absolute top-11 z-30 w-[min(86vw,430px)] rounded-2xl border border-slate-200 bg-white p-3 shadow-2xl">
                    <StepMenu onPick={type => { setOpen(false); add(listRef, index, type) }} />
                </div>
            )}
        </div>
    )
}
