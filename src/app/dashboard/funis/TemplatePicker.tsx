'use client'
import { useState } from 'react'
import { Loader2, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { STEP_CONFIG } from './step-config'
import { TEMPLATES, type Template } from './model'

const ICONS = TEMPLATES.map(t => t.build().map(s => s.type))

export function TemplatePicker({ busy, onClose, onCreate }: { busy: boolean; onClose: () => void; onCreate: (template: Template, name: string) => void }) {
    const [chosen, setChosen] = useState(0)
    const [name, setName] = useState('')
    const template = TEMPLATES[chosen]
    return (
        <div className="fixed inset-0 z-[130] flex items-end justify-center bg-slate-900/50 backdrop-blur-sm sm:items-center sm:p-4" onClick={onClose}>
            <form role="dialog" aria-modal="true" aria-label="Criar um funil" onClick={e => e.stopPropagation()}
                onSubmit={e => { e.preventDefault(); onCreate(template, name.trim() || template.title) }}
                onKeyDown={e => { if (e.key === 'Escape') onClose() }}
                className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl sm:p-6">
                <div className="flex items-start justify-between gap-3">
                    <div>
                        <h2 className="text-lg font-bold text-slate-900">Como você quer começar?</h2>
                        <p className="text-sm text-slate-500">Escolha um modelo. Depois é só trocar os textos e gravar seus áudios.</p>
                    </div>
                    <button type="button" onClick={onClose} aria-label="Fechar" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"><X className="w-5 h-5" /></button>
                </div>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    {TEMPLATES.map((t, i) => (
                        <button key={t.key} type="button" onClick={() => setChosen(i)} aria-pressed={chosen === i}
                            className={cn('rounded-2xl border-2 p-4 text-left transition-all', chosen === i ? 'border-emerald-500 bg-emerald-50/60 shadow-md' : 'border-slate-200 hover:border-emerald-300')}>
                            <span className="text-2xl">{t.emoji}</span>
                            <span className="mt-1 block text-sm font-bold text-slate-900">{t.title}</span>
                            <span className="mt-0.5 block text-xs leading-snug text-slate-500">{t.description}</span>
                            <span className="mt-2.5 flex flex-wrap gap-1">
                                {ICONS[i].map((type, n) => {
                                    const { icon: Icon, tile } = STEP_CONFIG[type]
                                    return <span key={n} className={cn('flex h-6 w-6 items-center justify-center rounded-md', tile)}><Icon className="w-3 h-3" /></span>
                                })}
                            </span>
                        </button>
                    ))}
                </div>
                <label className="mt-4 block text-xs font-semibold text-slate-600">Nome do funil</label>
                <input autoFocus value={name} onChange={e => setName(e.target.value)} placeholder={template.title}
                    className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/40" />
                <p className="mt-1.5 text-[11px] text-slate-500">Dica: com o mesmo nome de uma campanha, o funil dispara quando o cliente se interessa por aquele produto.</p>
                <div className="mt-5 flex justify-end gap-2">
                    <button type="button" onClick={onClose} className="rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-100">Cancelar</button>
                    <button type="submit" disabled={busy} className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60">
                        {busy && <Loader2 className="w-4 h-4 animate-spin" />} Criar funil
                    </button>
                </div>
            </form>
        </div>
    )
}
