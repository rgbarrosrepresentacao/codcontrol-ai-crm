'use client'
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Loader2, Gift, RefreshCw, Info } from 'lucide-react'
import { PageShell, PageHeader, StatCard, cardClass, buttonClass, EmptyState } from '@/components/ui/page'
import { cn } from '@/lib/utils'

type Status = 'ok' | 'acabando' | 'zerado' | 'chave_propria'
interface Row {
    userId: string; name: string; email: string; mode: 'credits' | 'own_key'; status: Status
    balanceMicros: number; spent30Micros: number; conversations30: number
    lastRechargeAt: string | null; rechargedTotalMicros: number; onlyTrial: boolean
}
interface Summary {
    recharges30Micros: number; openaiCost30Micros: number; result30Micros: number; balancesHeldMicros: number
    trialGifts30Micros: number; customersCredits: number; customersOwnKey: number; lowCount: number; emptyCount: number; onlyTrialCount: number
}

const money = (m: number) => (m / 1_000_000).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const STATUS: Record<Status, { label: string; cls: string }> = {
    ok: { label: '🟢 Ok', cls: 'bg-emerald-50 text-emerald-700' },
    acabando: { label: '🟡 Acabando', cls: 'bg-amber-50 text-amber-700' },
    zerado: { label: '🔴 Zerado', cls: 'bg-rose-50 text-rose-700' },
    chave_propria: { label: 'Chave própria', cls: 'bg-slate-100 text-slate-600' },
}
type Filter = 'todos' | 'acabando' | 'zerado' | 'teste'

export default function AdminCreditosPage() {
    const [rows, setRows] = useState<Row[]>([])
    const [summary, setSummary] = useState<Summary | null>(null)
    const [loading, setLoading] = useState(true)
    const [denied, setDenied] = useState(false)
    const [filter, setFilter] = useState<Filter>('todos')
    const [giving, setGiving] = useState<string | null>(null)
    const [amount, setAmount] = useState('')
    const [note, setNote] = useState('')
    const [saving, setSaving] = useState(false)

    const load = async () => {
        setLoading(true)
        try {
            const res = await fetch('/api/admin/ai-credits', { cache: 'no-store' })
            if (res.status === 401) { setDenied(true); return }
            const json = await res.json()
            if (!res.ok) throw new Error(json.error || 'Erro')
            setRows(json.rows); setSummary(json.summary)
        } catch (err) {
            toast.error(err instanceof Error ? err.message : 'Não consegui carregar.')
        } finally {
            setLoading(false)
        }
    }
    useEffect(() => { load() }, [])

    const visible = useMemo(() => rows.filter(r =>
        filter === 'todos' ? true : filter === 'teste' ? r.onlyTrial : r.status === filter), [rows, filter])

    const give = async (userId: string) => {
        const reais = Number(amount.replace(',', '.'))
        if (!Number.isFinite(reais) || reais === 0) { toast.error('Digite um valor, por exemplo 10 (ou -5 para tirar).'); return }
        setSaving(true)
        try {
            const res = await fetch('/api/admin/ai-credits', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ userId, reais, note }),
            })
            const json = await res.json()
            if (!res.ok) throw new Error(json.error || 'Erro')
            toast.success(`Lançado! Saldo agora: ${money(json.balanceMicros ?? 0)}`)
            setGiving(null); setAmount(''); setNote('')
            await load()
        } catch (err) {
            toast.error(err instanceof Error ? err.message : 'Não consegui lançar.')
        } finally {
            setSaving(false)
        }
    }

    if (denied) return <PageShell><EmptyState icon={<Info className="w-5 h-5" />} title="Área do administrador">Só o administrador do CodControl vê os créditos dos clientes.</EmptyState></PageShell>

    return (
        <PageShell>
            <PageHeader
                title="Créditos dos clientes"
                description="Saldo e gasto de IA de cada cliente, e quanto a IA deu de resultado para você nos últimos 30 dias."
                actions={<button className={buttonClass.secondary} onClick={load} disabled={loading}>{loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />} Atualizar</button>}
            />

            {summary && (
                <>
                    <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
                        <StatCard label="Recargas pagas (30 dias)" value={money(summary.recharges30Micros)} tone="emerald" hint="dinheiro que entrou" />
                        <StatCard label="Custo na OpenAI (30 dias)" value={money(summary.openaiCost30Micros)} hint="dos clientes em créditos" />
                        <StatCard label="Resultado da IA (30 dias)" value={money(summary.result30Micros)} tone={summary.result30Micros >= 0 ? 'emerald' : 'rose'} hint="recargas − custo" />
                        <StatCard label="Saldo guardado dos clientes" value={money(summary.balancesHeldMicros)} hint="já pago, ainda vai ser usado" />
                    </div>
                    <p className="text-xs text-slate-500 flex items-start gap-1.5">
                        <Gift className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        Presentes de teste dados nos últimos 30 dias: {money(summary.trialGifts30Micros)} · {summary.customersCredits} clientes em créditos · {summary.customersOwnKey} com chave própria.
                        O custo na OpenAI é uma estimativa (câmbio com folga); o valor exato fica na sua conta da OpenAI, em Uso, separado por projeto.
                    </p>
                </>
            )}

            <div className="flex flex-wrap gap-2">
                {([
                    ['todos', `Todos (${rows.length})`],
                    ['acabando', `🟡 Acabando (${summary?.lowCount ?? 0})`],
                    ['zerado', `🔴 Zerados (${summary?.emptyCount ?? 0})`],
                    ['teste', `Só usaram o teste (${summary?.onlyTrialCount ?? 0})`],
                ] as Array<[Filter, string]>).map(([f, label]) => (
                    <button key={f} onClick={() => setFilter(f)} className={cn('h-8 px-3 rounded-full text-sm border transition-colors', filter === f ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50')}>{label}</button>
                ))}
            </div>

            <div className={cn(cardClass, 'overflow-x-auto')}>
                {loading && rows.length === 0 ? (
                    <p className="p-5 text-sm text-slate-500 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Carregando…</p>
                ) : visible.length === 0 ? (
                    <p className="p-5 text-sm text-slate-500">{rows.length === 0 ? 'Ainda não há clientes com créditos de IA.' : 'Nenhum cliente neste filtro.'}</p>
                ) : (
                    <table className="w-full text-sm min-w-[760px]">
                        <thead>
                            <tr className="text-left text-xs text-slate-500 border-b border-slate-100">
                                <th className="px-4 py-3 font-medium">Cliente</th>
                                <th className="px-4 py-3 font-medium">Situação</th>
                                <th className="px-4 py-3 font-medium text-right">Saldo</th>
                                <th className="px-4 py-3 font-medium text-right">Gasto (30 dias)</th>
                                <th className="px-4 py-3 font-medium text-right">Conversas (30 dias)</th>
                                <th className="px-4 py-3 font-medium">Última recarga</th>
                                <th className="px-4 py-3" />
                            </tr>
                        </thead>
                        <tbody>
                            {visible.map(r => (
                                <tr key={r.userId} className="border-b border-slate-50 align-top">
                                    <td className="px-4 py-3">
                                        <p className="font-medium text-slate-900">{r.name}</p>
                                        <p className="text-xs text-slate-500">{r.email}</p>
                                        {r.onlyTrial && <p className="text-xs text-amber-700 mt-1">Só usou o teste: vale chamar e oferecer ajuda.</p>}
                                    </td>
                                    <td className="px-4 py-3"><span className={cn('inline-block whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium', STATUS[r.status].cls)}>{STATUS[r.status].label}</span></td>
                                    <td className="px-4 py-3 text-right tabular-nums">{r.mode === 'credits' ? money(r.balanceMicros) : '—'}</td>
                                    <td className="px-4 py-3 text-right tabular-nums">{money(r.spent30Micros)}</td>
                                    <td className="px-4 py-3 text-right tabular-nums">{r.conversations30}</td>
                                    <td className="px-4 py-3 text-slate-600">{r.lastRechargeAt ? new Date(r.lastRechargeAt).toLocaleDateString('pt-BR') : 'Nunca'}</td>
                                    <td className="px-4 py-3 text-right">
                                        {giving === r.userId ? (
                                            <div className="flex flex-col gap-2 items-end">
                                                <input value={amount} onChange={e => setAmount(e.target.value)} placeholder="Valor (ex.: 10)" inputMode="decimal" className="w-36 h-8 rounded-lg border border-slate-200 px-2 text-sm" />
                                                <input value={note} onChange={e => setNote(e.target.value)} placeholder="Motivo (opcional)" maxLength={200} className="w-36 h-8 rounded-lg border border-slate-200 px-2 text-sm" />
                                                <div className="flex gap-2">
                                                    <button className={buttonClass.secondary} onClick={() => { setGiving(null); setAmount(''); setNote('') }} disabled={saving}>Cancelar</button>
                                                    <button className={buttonClass.primary} onClick={() => give(r.userId)} disabled={saving}>{saving ? <Loader2 className="w-4 h-4 animate-spin" /> : null} Lançar</button>
                                                </div>
                                                {r.mode !== 'credits' && <p className="text-[11px] text-slate-500 max-w-[180px] text-right">Este cliente usa a própria chave: o crédito só vale se ele mudar para Créditos CodControl.</p>}
                                            </div>
                                        ) : (
                                            <button className={cn(buttonClass.secondary, 'whitespace-nowrap')} onClick={() => { setGiving(r.userId); setAmount(''); setNote('') }}><Gift className="w-4 h-4" /> Dar crédito</button>
                                        )}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>
        </PageShell>
    )
}
