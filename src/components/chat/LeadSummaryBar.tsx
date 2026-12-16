'use client'
import { useState } from 'react'
import { Sparkles, ChevronDown, ChevronUp } from 'lucide-react'
import { cn } from '@/lib/utils'
import { leadSummaryView, type LeadIntelligence, type SummaryTone } from './lead-summary'

const STORAGE_KEY = 'chat-resumo-aberto'

const TONE: Record<SummaryTone, string> = {
    slate: 'bg-slate-100 text-slate-600 ring-slate-200',
    amber: 'bg-amber-50 text-amber-700 ring-amber-200',
    orange: 'bg-orange-50 text-orange-700 ring-orange-200',
    emerald: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
    rose: 'bg-rose-50 text-rose-700 ring-rose-200',
}

/** Faixa com o resumo da cliente (o que quer, o que trava, próximo passo), no topo da conversa. */
export default function LeadSummaryBar({ intelligence }: { intelligence: LeadIntelligence | null | undefined }) {
    // A faixa só aparece depois de escolher uma conversa (no navegador), então dá para ler a escolha já no início.
    const [open, setOpen] = useState(() => {
        try { return typeof window === 'undefined' || localStorage.getItem(STORAGE_KEY) !== '0' } catch { return true }
    })
    const [full, setFull] = useState(false)

    const view = leadSummaryView(intelligence)
    if (!view) return null

    const toggle = () => {
        const next = !open
        setOpen(next)
        try { localStorage.setItem(STORAGE_KEY, next ? '1' : '0') } catch { /* sem localStorage */ }
    }

    const rows: { icon: string; label: string; text: string | null }[] = [
        { icon: '📝', label: 'O que ela quer', text: view.want },
        { icon: '🚧', label: 'O que trava', text: view.blocker },
        { icon: '👉', label: 'Próximo passo', text: view.next },
    ]

    return (
        <div className="border-b border-slate-200 bg-white px-4 md:px-6 py-2">
            <button
                type="button"
                onClick={toggle}
                aria-expanded={open}
                className="flex w-full items-center gap-2 text-left"
            >
                <Sparkles className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span className="text-xs font-semibold text-slate-700">Resumo da IA</span>
                {view.stage && (
                    <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1', TONE[view.stage.tone])}>
                        {view.stage.label}
                    </span>
                )}
                {view.when && <span className="text-[11px] text-slate-400 truncate">feito {view.when}</span>}
                <span className="ml-auto text-slate-400">
                    {open ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </span>
            </button>

            {open && (
                <button
                    type="button"
                    onClick={() => setFull(f => !f)}
                    title={full ? 'Mostrar menos' : 'Mostrar o texto todo'}
                    className="mt-1.5 flex w-full flex-col gap-1 text-left"
                >
                    {rows.filter(r => r.text).map(r => (
                        <p key={r.label} className={cn('text-[13px] leading-snug text-slate-700', !full && 'line-clamp-1')}>
                            <span aria-hidden>{r.icon} </span>
                            <span className="font-semibold text-slate-900">{r.label}:</span> {r.text}
                        </p>
                    ))}
                </button>
            )}
        </div>
    )
}
