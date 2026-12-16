'use client'

import { useCallback, useEffect, useState } from 'react'
import { History, Loader2, RotateCcw, ChevronDown, ChevronUp } from 'lucide-react'
import { toast } from 'sonner'
import { supabase } from '@/lib/supabase'
import { cn } from '@/lib/utils'
import { PageShell, PageHeader, EmptyState, cardClass, buttonClass } from '@/components/ui/page'
import {
    type RuleHistoryEntry, type RuleKind,
    SOURCE_LABEL, entryTitle, sizeChange, restoreTarget,
} from '@/services/ai-rules/history'

const FILTERS: { value: RuleKind | 'todos'; label: string }[] = [
    { value: 'todos', label: 'Tudo' },
    { value: 'manual', label: 'Manuais de vendas' },
    { value: 'regras_gerais', label: 'Regras gerais' },
    { value: 'lembretes', label: 'Lembretes' },
]

function when(iso: string): string {
    const d = new Date(iso)
    const day = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' }).format(d)
    const hm = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }).format(d)
    return `${day} às ${hm}`
}

export default function HistoricoRegrasPage() {
    const [rows, setRows] = useState<RuleHistoryEntry[]>([])
    const [loading, setLoading] = useState(true)
    const [filter, setFilter] = useState<RuleKind | 'todos'>('todos')
    const [openId, setOpenId] = useState<string | null>(null)
    const [restoring, setRestoring] = useState<string | null>(null)

    const load = useCallback(async () => {
        const { data, error } = await supabase
            .from('ai_rules_history')
            .select('id, kind, target_id, target_name, old_text, new_length, source, changed_at')
            .order('changed_at', { ascending: false })
            .limit(200)
        if (error) toast.error('Não consegui carregar o histórico.')
        setRows((data as RuleHistoryEntry[]) || [])
        setLoading(false)
    }, [])

    useEffect(() => {
        void load()
    }, [load])

    async function restore(e: RuleHistoryEntry) {
        const ok = window.confirm(
            `Voltar "${entryTitle(e)}" para o texto de ${when(e.changed_at)}?\n\n` +
            'A IA passa a usar esse texto na próxima mensagem. O texto de agora fica guardado aqui no histórico, então dá para desfazer.'
        )
        if (!ok) return
        setRestoring(e.id)
        try {
            const { data: { user } } = await supabase.auth.getUser()
            if (!user) throw new Error('sem login')
            const { table, column } = restoreTarget(e.kind)
            const { data, error } = await supabase
                .from(table)
                .update({ [column]: e.old_text, updated_at: new Date().toISOString() })
                .eq('id', e.target_id)
                .eq('user_id', user.id)
                .select('id')
            if (error) throw error
            if (!data?.length) {
                toast.error('Não achei esse texto para trocar. O produto ou a configuração pode ter sido apagado.')
                return
            }
            toast.success('Pronto! A IA já usa o texto antigo.')
            await load()
        } catch {
            toast.error('Não consegui voltar o texto. Tente de novo.')
        } finally {
            setRestoring(null)
        }
    }

    const shown = filter === 'todos' ? rows : rows.filter(r => r.kind === filter)

    return (
        <PageShell>
            <PageHeader
                title="Histórico das regras"
                description="Toda vez que o manual de vendas, as regras gerais da IA ou o texto dos lembretes mudam, o texto de antes fica guardado aqui. Se uma mudança piorar as vendas, é só voltar."
            />

            <div className="flex flex-wrap gap-2">
                {FILTERS.map(f => (
                    <button
                        key={f.value}
                        type="button"
                        onClick={() => setFilter(f.value)}
                        className={cn(
                            'h-8 px-3 rounded-full text-sm font-medium ring-1 transition-colors',
                            filter === f.value ? 'bg-emerald-600 text-white ring-emerald-600' : 'bg-white text-slate-600 ring-slate-200 hover:bg-slate-50'
                        )}
                    >
                        {f.label}
                    </button>
                ))}
            </div>

            {loading ? (
                <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-slate-400" /></div>
            ) : shown.length === 0 ? (
                <EmptyState icon={<History className="w-6 h-6" />} title="Nenhuma troca guardada ainda">
                    A partir de agora, cada troca nas regras da IA aparece aqui.
                </EmptyState>
            ) : (
                <div className="space-y-3">
                    {shown.map(e => {
                        const open = openId === e.id
                        return (
                            <div key={e.id} className={cn(cardClass, 'p-4')}>
                                <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                                    <div className="min-w-0 flex-1">
                                        <p className="font-medium text-slate-900">{entryTitle(e)}</p>
                                        <p className="text-xs text-slate-500 mt-0.5">
                                            Trocado em {when(e.changed_at)} · {SOURCE_LABEL[e.source] || e.source} · {sizeChange(e)}
                                        </p>
                                    </div>
                                    <div className="flex gap-2 shrink-0">
                                        <button type="button" className={buttonClass.secondary} onClick={() => setOpenId(open ? null : e.id)}>
                                            {open ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                                            {open ? 'Esconder' : 'Ver texto antigo'}
                                        </button>
                                        <button
                                            type="button"
                                            className={buttonClass.primary}
                                            disabled={restoring !== null}
                                            onClick={() => restore(e)}
                                        >
                                            {restoring === e.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <RotateCcw className="w-4 h-4" />}
                                            Voltar a este texto
                                        </button>
                                    </div>
                                </div>
                                {open && (
                                    <pre className="mt-3 max-h-[420px] overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-50 ring-1 ring-slate-100 p-3 text-[13px] leading-relaxed text-slate-700 font-sans">
                                        {e.old_text}
                                    </pre>
                                )}
                            </div>
                        )
                    })}
                </div>
            )}
        </PageShell>
    )
}
