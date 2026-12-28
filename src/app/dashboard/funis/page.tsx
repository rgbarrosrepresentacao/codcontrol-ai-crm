'use client'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Check, Copy, Eye, Loader2, Plus, Save, Send, Star, Trash2, Workflow, X, Zap } from 'lucide-react'
import { cn } from '@/lib/utils'
import { supabase } from '@/lib/supabase'
import type { FlowEdge, FlowStep } from '@/services/whatsapp/funnel-flow'
import { FlowList } from './FlowList'
import { PhonePreview } from './PhonePreview'
import { TemplatePicker } from './TemplatePicker'
import { EditorContext, type Branch, type EditorApi } from './editor-context'
import { STEP_CONFIG } from './step-config'
import {
    BLANK_PROBLEM, copyStep, countSteps, findStep, flowFromRows, flowProblems, insertStep, locate, moveStep, newStep,
    removeStep, rowsFromFlow, updateStep, type Flow, type Template,
} from './model'

interface FunnelRow { id: string; name: string; is_default: boolean; is_active: boolean; instance_id: string | null }
interface NumberRow { id: string; display_name: string | null; instance_name: string; phone_number: string | null; provider_type: string | null }

const FUNNEL_COLUMNS = 'id, name, is_default, is_active, instance_id'
const numberLabel = (n: NumberRow) => `${n.display_name || n.instance_name}${n.phone_number ? ` (${n.phone_number})` : ''} · ${n.provider_type === 'META' ? 'API Oficial' : 'QR Code'}`

const snapshot = (flow: Flow | null) => (flow ? JSON.stringify(flow) : '')
const message = (err: unknown) => (err && typeof err === 'object' && 'message' in err ? String(err.message) : 'erro desconhecido')

/** Grava os blocos e as ligações do funil. */
async function writeFlow(funnelId: string, flow: Flow): Promise<void> {
    const { rows, edges } = rowsFromFlow(flow, funnelId)
    const saved = await supabase.from('funnel_steps').upsert(rows)
    if (saved.error) throw saved.error
    const removed = await supabase.from('funnel_steps').delete().eq('funnel_id', funnelId).not('id', 'in', `(${rows.map(r => r.id).join(',')})`)
    if (removed.error) throw removed.error
    const cleared = await supabase.from('funnel_edges').delete().eq('funnel_id', funnelId)
    if (cleared.error) throw cleared.error
    if (edges.length) {
        const linked = await supabase.from('funnel_edges').insert(edges)
        if (linked.error) throw linked.error
    }
}

export default function FunnelsPage() {
    const router = useRouter()
    const [funnels, setFunnels] = useState<FunnelRow[]>([])
    const [numbers, setNumbers] = useState<NumberRow[]>([])
    const [counts, setCounts] = useState<Record<string, number>>({})
    const [selectedId, setSelectedId] = useState<string | null>(null)
    const [flow, setFlow] = useState<Flow | null>(null)
    const [savedFlow, setSavedFlow] = useState('')
    const [loading, setLoading] = useState(true)
    const [saving, setSaving] = useState(false)
    const [testing, setTesting] = useState(false)
    const [picking, setPicking] = useState(false)
    const [creating, setCreating] = useState(false)
    const [phoneOpen, setPhoneOpen] = useState(false)
    const [selectedStep, setSelectedStep] = useState<string | null>(null)
    const [dragging, setDragging] = useState<string | null>(null)
    const [branches, setBranches] = useState<Record<string, Branch>>({})
    const opening = useRef<string | null>(null)

    const funnel = funnels.find(f => f.id === selectedId) || null
    const dirty = !!flow && snapshot(flow) !== savedFlow
    const problemList = useMemo(() => (flow ? flowProblems(flow) : []), [flow])
    const problems = useMemo(() => new Map(problemList.map(p => [p.id, p.message])), [problemList])

    async function open(id: string) {
        opening.current = id
        setSelectedId(id)
        setFlow(null)
        setSelectedStep(null)
        setBranches({})
        const [steps, edges] = await Promise.all([
            supabase.from('funnel_steps').select('*').eq('funnel_id', id).order('order_index'),
            supabase.from('funnel_edges').select('*').eq('funnel_id', id),
        ])
        if (opening.current !== id) return
        if (steps.error || edges.error) { toast.error('Não consegui abrir o funil. Recarregue a página.'); return }
        const loaded = flowFromRows(steps.data as FlowStep[], edges.data as FlowEdge[])
        setSavedFlow(snapshot(loaded))
        setFlow(loaded)
    }

    useEffect(() => {
        (async () => {
            const { data, error } = await supabase.from('funnels').select(FUNNEL_COLUMNS).order('created_at', { ascending: false })
            if (error) toast.error('Não consegui carregar os funis.')
            const list = (data || []) as FunnelRow[]
            setFunnels(list)
            setLoading(false)
            void supabase.from('whatsapp_instances').select('id, display_name, instance_name, phone_number, provider_type').neq('provider_type', 'INSTAGRAM').order('created_at')
                .then(res => setNumbers((res.data || []) as NumberRow[]))
            if (!list.length) return
            void open((list.find(f => f.is_default) || list[0]).id)
            const { data: steps } = await supabase.from('funnel_steps').select('funnel_id, node_type').in('funnel_id', list.map(f => f.id))
            const total: Record<string, number> = {}
            for (const s of steps || []) if (s.node_type !== 'start') total[s.funnel_id] = (total[s.funnel_id] || 0) + 1
            setCounts(total)
        })()
    }, [])

    // Mudanças não salvas: avisa antes de fechar a aba ou trocar de menu.
    useEffect(() => {
        if (!dirty) return
        const beforeUnload = (e: BeforeUnloadEvent) => e.preventDefault()
        const leaving = (e: MouseEvent) => {
            const link = (e.target as HTMLElement).closest('a[href]')
            if (link && link.getAttribute('target') !== '_blank' && !confirm('Você tem mudanças não salvas neste funil. Sair mesmo assim?')) {
                e.preventDefault()
                e.stopPropagation()
            }
        }
        window.addEventListener('beforeunload', beforeUnload)
        document.addEventListener('click', leaving, true)
        return () => {
            window.removeEventListener('beforeunload', beforeUnload)
            document.removeEventListener('click', leaving, true)
        }
    }, [dirty])

    const select = (id: string) => {
        if (id === selectedId) return
        if (dirty && !confirm('Você tem mudanças não salvas neste funil. Descartar?')) return
        void open(id)
    }

    const patchFunnel = (id: string, patch: Partial<FunnelRow>) => setFunnels(list => list.map(f => (f.id === id ? { ...f, ...patch } : f)))

    async function save(): Promise<boolean> {
        if (!funnel || !flow) return false
        if (funnel.is_active && problemList.some(p => p.message === BLANK_PROBLEM)) {
            toast.error('Este funil está ligado: complete os trechos entre [colchetes] antes de salvar.')
            return false
        }
        setSaving(true)
        try {
            await writeFlow(funnel.id, flow)
            await supabase.from('funnels').update({ updated_at: new Date().toISOString() }).eq('id', funnel.id)
            setSavedFlow(snapshot(flow))
            setCounts(c => ({ ...c, [funnel.id]: countSteps(flow.steps) + flow.loose.length }))
            toast.success(funnel.is_active && problemList.length ? 'Salvo. Os blocos incompletos são pulados.' : 'Funil salvo ✅')
            return true
        } catch (err) {
            toast.error(`Não consegui salvar: ${message(err)}`)
            return false
        } finally {
            setSaving(false)
        }
    }

    useEffect(() => {
        const shortcut = (e: KeyboardEvent) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                e.preventDefault()
                if (dirty && !saving) void save()
            }
        }
        window.addEventListener('keydown', shortcut)
        return () => window.removeEventListener('keydown', shortcut)
    })

    const showProblem = () => {
        const first = problemList[0]
        if (!first) return
        toast.error(`Falta pouco: ${first.message.toLowerCase()}.`)
        if (first.id) {
            setSelectedStep(first.id)
            setTimeout(() => document.getElementById(`bloco-${first.id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 50)
        }
    }

    async function toggleActive() {
        if (!funnel || !flow) return
        const turnOn = !funnel.is_active
        if (turnOn) {
            if (problemList.length) return showProblem()
            if (dirty && !(await save())) return
        }
        const { error } = await supabase.from('funnels').update({ is_active: turnOn }).eq('id', funnel.id)
        if (error) return toast.error('Não consegui mudar. Tente de novo.')
        patchFunnel(funnel.id, { is_active: turnOn })
        toast.success(turnOn ? 'Funil ligado 🚀' : 'Funil desligado')
    }

    async function toggleDefault() {
        if (!funnel) return
        const makeDefault = !funnel.is_default
        if (makeDefault && !funnel.is_active) return toast.error('Ligue o funil antes de deixar como principal.')
        const { data: { user } } = await supabase.auth.getUser()
        if (!user) return
        // Um principal por número (e um para "todos os números").
        if (makeDefault) await clearDefault(user.id, funnel.instance_id)
        const { error } = await supabase.from('funnels').update({ is_default: makeDefault }).eq('id', funnel.id)
        if (error) return toast.error('Não consegui mudar. Tente de novo.')
        setFunnels(list => list.map(f => ({ ...f, is_default: f.id === funnel.id ? makeDefault : makeDefault && f.instance_id === funnel.instance_id ? false : f.is_default })))
        toast.success(makeDefault ? 'Este é o funil principal ⭐ Todo cliente novo passa por ele.' : 'Deixou de ser o principal')
    }

    async function clearDefault(userId: string, instanceId: string | null) {
        const query = supabase.from('funnels').update({ is_default: false }).eq('user_id', userId)
        await (instanceId ? query.eq('instance_id', instanceId) : query.is('instance_id', null))
    }

    async function chooseNumber(value: string) {
        if (!funnel) return
        const instanceId = value || null
        const { data: { user } } = await supabase.auth.getUser()
        if (!user) return
        if (funnel.is_default) await clearDefault(user.id, instanceId)
        const { error } = await supabase.from('funnels').update({ instance_id: instanceId, is_default: funnel.is_default }).eq('id', funnel.id)
        if (error) return toast.error('Não consegui mudar o número. Tente de novo.')
        setFunnels(list => list.map(f => (f.id === funnel.id ? { ...f, instance_id: instanceId }
            : funnel.is_default && f.instance_id === instanceId ? { ...f, is_default: false } : f)))
        toast.success(instanceId ? 'Pronto: este funil só dispara nesse número ✅' : 'Este funil dispara em todos os números')
    }

    async function createFunnel(name: string, content: Flow, instanceId: string | null = null) {
        setCreating(true)
        try {
            const { data: { user } } = await supabase.auth.getUser()
            if (!user) throw new Error('Sua sessão expirou. Entre de novo.')
            const { data, error } = await supabase.from('funnels').insert({ name, user_id: user.id, is_active: false, instance_id: instanceId }).select(FUNNEL_COLUMNS).single()
            if (error) throw error
            try {
                await writeFlow(data.id, content)
            } catch (err) {
                await supabase.from('funnels').delete().eq('id', data.id)
                throw err
            }
            setFunnels(list => [data as FunnelRow, ...list])
            setCounts(c => ({ ...c, [data.id]: countSteps(content.steps) }))
            setPicking(false)
            opening.current = data.id
            setSelectedId(data.id)
            setSelectedStep(null)
            setBranches({})
            setSavedFlow(snapshot(content))
            setFlow(content)
        } catch (err) {
            toast.error(`Não consegui criar o funil: ${message(err)}`)
        } finally {
            setCreating(false)
        }
    }

    const fromTemplate = (template: Template, name: string) => {
        if (dirty && !confirm('Você tem mudanças não salvas no funil aberto. Descartar?')) return
        void createFunnel(name, { startId: crypto.randomUUID(), steps: template.build(), loose: [] })
    }

    const duplicateFunnel = () => {
        if (!funnel || !flow) return
        void createFunnel(`${funnel.name} (cópia)`, { startId: crypto.randomUUID(), steps: flow.steps.map(copyStep), loose: flow.loose.map(copyStep) }, funnel.instance_id)
    }

    async function deleteFunnel() {
        if (!funnel || !confirm(`Apagar o funil "${funnel.name}"? Não dá para desfazer.`)) return
        const { error } = await supabase.from('funnels').delete().eq('id', funnel.id)
        if (error) return toast.error('Não consegui apagar.')
        const rest = funnels.filter(f => f.id !== funnel.id)
        setFunnels(rest)
        toast.success('Funil apagado')
        if (rest.length) void open(rest[0].id)
        else { setSelectedId(null); setFlow(null) }
    }

    async function rename(value: string) {
        if (!funnel) return
        const name = value.trim()
        if (!name || name === funnel.name) return
        const { error } = await supabase.from('funnels').update({ name }).eq('id', funnel.id)
        if (error) return toast.error('Não consegui mudar o nome.')
        patchFunnel(funnel.id, { name })
    }

    async function test() {
        if (!funnel || !flow) return
        if (!flow.steps.length) return toast.error('O funil está vazio.')
        if (dirty && !(await save())) return
        setTesting(true)
        const waiting = toast.loading('Enviando o funil para o seu WhatsApp...')
        try {
            const res = await fetch('/api/funnels/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ funnelId: funnel.id }) })
            const data = await res.json().catch(() => ({}))
            if (!res.ok) {
                toast.error(data.error || 'Não consegui enviar o teste.', {
                    id: waiting,
                    action: data.code === 'sem_numero' ? { label: 'Cadastrar', onClick: () => router.push('/dashboard/configuracoes') } : undefined,
                })
            } else if (!data.sent || data.failed) {
                toast.error(data.official
                    ? 'O WhatsApp oficial só entrega o teste se você tiver mandado uma mensagem para o seu número de vendas nas últimas 24 horas. Mande um "oi" e teste de novo.'
                    : 'Algumas mensagens não saíram. Veja se o número está conectado e tente de novo.', { id: waiting, duration: 10000 })
            } else {
                toast.success('Pronto! Olhe o seu WhatsApp 📲', { id: waiting })
            }
        } catch {
            toast.error('Não consegui enviar o teste.', { id: waiting })
        } finally {
            setTesting(false)
        }
    }

    const change = (fn: (current: Flow) => Flow) => setFlow(current => (current ? fn(current) : current))

    const editor: EditorApi | null = flow && {
        flow,
        problems,
        selected: selectedStep,
        dragging,
        branchOf: id => branches[id] || 'yes',
        setBranch: (id, branch) => setBranches(b => ({ ...b, [id]: branch })),
        select: setSelectedStep,
        setDragging,
        update: (id, patch) => change(f => updateStep(f, id, patch)),
        add: (ref, index, type) => {
            const step = newStep(type)
            change(f => insertStep(f, ref, index, step))
            setSelectedStep(step.id)
        },
        move: (id, ref, index) => {
            setDragging(null)
            change(f => moveStep(f, id, ref, index))
        },
        remove: step => {
            const inside = countSteps(step.yes) + countSteps(step.no)
            if (inside && !confirm(`Apagar a pergunta e os ${inside} blocos dos caminhos Sim e Não?`)) return
            change(f => removeStep(f, step.id))
        },
        duplicate: (step, ref, index) => {
            const copy = copyStep(step)
            change(f => insertStep(f, ref, index + 1, copy))
            setSelectedStep(copy.id)
        },
    }

    const newButton = (
        <button type="button" onClick={() => setPicking(true)}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-sm font-bold text-white shadow-sm hover:bg-emerald-700">
            <Plus className="w-4 h-4" /> Novo funil
        </button>
    )

    const iconButton = 'rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700'
    const tool = 'inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-2.5 py-2 text-xs font-bold text-slate-700 hover:border-emerald-400 hover:text-emerald-700 disabled:opacity-50'

    const header = funnel && (
        <header className="sticky top-0 z-20 space-y-2 border-b border-slate-200 bg-white/95 px-3 py-2.5 backdrop-blur sm:px-4">
            <div className="flex items-center gap-2">
                <input key={funnel.id} defaultValue={funnel.name} aria-label="Nome do funil" onBlur={e => void rename(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
                    className="min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-2 py-1 text-base font-bold text-slate-900 hover:border-slate-200 focus:border-emerald-400 focus:outline-none" />
                <button type="button" role="switch" aria-checked={funnel.is_active} onClick={() => void toggleActive()}
                    className={cn('inline-flex shrink-0 items-center gap-2 rounded-full border px-2.5 py-1.5 text-xs font-bold', funnel.is_active ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-slate-200 bg-slate-100 text-slate-500')}>
                    <span className={cn('relative h-4 w-7 rounded-full transition-colors', funnel.is_active ? 'bg-emerald-500' : 'bg-slate-300')}>
                        <span className={cn('absolute top-0.5 h-3 w-3 rounded-full bg-white transition-all', funnel.is_active ? 'left-[14px]' : 'left-0.5')} />
                    </span>
                    {funnel.is_active ? 'Ligado' : 'Desligado'}
                </button>
                <button type="button" onClick={() => void toggleDefault()} aria-pressed={funnel.is_default} aria-label="Funil principal" title="Todo cliente novo passa pelo funil principal"
                    className={cn('inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-xs font-bold', funnel.is_default ? 'border-amber-300 bg-amber-50 text-amber-700' : 'border-slate-200 text-slate-500 hover:border-amber-300')}>
                    <Star className={cn('w-4 h-4', funnel.is_default && 'fill-amber-400 text-amber-500')} /> <span className="hidden sm:inline">Principal</span>
                </button>
            </div>
            {numbers.length > 0 && (
                <label className="flex items-center gap-2 px-2 text-xs font-bold text-slate-600">
                    <span className="shrink-0">Disparar em:</span>
                    <select value={funnel.instance_id || ''} onChange={e => void chooseNumber(e.target.value)}
                        className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-semibold text-slate-800 focus:border-emerald-400 focus:outline-none sm:max-w-sm">
                        <option value="">Todos os meus números</option>
                        {numbers.map(n => <option key={n.id} value={n.id}>Só {numberLabel(n)}</option>)}
                        {funnel.instance_id && !numbers.some(n => n.id === funnel.instance_id) && <option value={funnel.instance_id}>Número removido (não dispara)</option>}
                    </select>
                </label>
            )}
            <div className="flex items-center gap-1.5">
                <button type="button" onClick={() => setPhoneOpen(true)} disabled={!flow} className={cn(tool, 'xl:hidden')}>
                    <Eye className="w-4 h-4" /> <span>Ver<span className="hidden sm:inline"> no celular</span></span>
                </button>
                <button type="button" onClick={() => void test()} disabled={!flow || testing || saving} className={tool}>
                    {testing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} <span>Testar<span className="hidden sm:inline"> no meu WhatsApp</span></span>
                </button>
                <button type="button" onClick={duplicateFunnel} disabled={!flow || creating} title="Duplicar funil" aria-label="Duplicar funil" className={iconButton}><Copy className="w-4 h-4" /></button>
                <button type="button" onClick={() => void deleteFunnel()} title="Apagar funil" aria-label="Apagar funil" className={cn(iconButton, 'hover:!bg-rose-50 hover:!text-rose-600')}><Trash2 className="w-4 h-4" /></button>
                <button type="button" onClick={() => void save()} disabled={!dirty || saving}
                    className={cn('ml-auto inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition-colors sm:px-4', dirty ? 'bg-emerald-600 text-white shadow-sm hover:bg-emerald-700' : 'text-emerald-700')}>
                    {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : dirty ? <Save className="w-4 h-4" /> : <Check className="w-4 h-4" />}
                    {saving ? 'Salvando' : dirty ? 'Salvar' : 'Salvo'}
                </button>
            </div>
        </header>
    )

    return (
        <div className="flex min-h-full">
            <aside className="sticky top-0 hidden h-screen w-56 shrink-0 flex-col self-start border-r border-slate-200 bg-white lg:flex">
                <div className="space-y-3 border-b border-slate-100 p-3.5">
                    <div>
                        <h1 className="text-base font-extrabold text-slate-900">Funis de venda</h1>
                        <p className="text-[11px] text-slate-500">O funil fala, a IA escuta.</p>
                    </div>
                    <div className="grid">{newButton}</div>
                </div>
                <nav className="flex-1 space-y-1 overflow-y-auto p-2">
                    {funnels.map(f => (
                        <button key={f.id} type="button" onClick={() => select(f.id)} aria-current={f.id === selectedId}
                            className={cn('w-full rounded-xl border px-3 py-2 text-left transition-colors', f.id === selectedId ? 'border-emerald-300 bg-emerald-50' : 'border-transparent hover:bg-slate-50')}>
                            <span className="flex items-center gap-1.5">
                                <span className={cn('h-2 w-2 shrink-0 rounded-full', f.is_active ? 'bg-emerald-500' : 'bg-slate-300')} />
                                <span className="flex-1 truncate text-sm font-semibold text-slate-800">{f.name}</span>
                                {f.is_default && <Star className="w-3.5 h-3.5 shrink-0 fill-amber-400 text-amber-500" />}
                            </span>
                            <span className="ml-3.5 text-[11px] text-slate-500">{f.is_active ? 'Ligado' : 'Desligado'} · {counts[f.id] || 0} {counts[f.id] === 1 ? 'bloco' : 'blocos'}</span>
                        </button>
                    ))}
                </nav>
            </aside>

            <div className="flex min-w-0 flex-1 flex-col">
                <div className="flex items-center gap-2 border-b border-slate-200 bg-white p-3 lg:hidden">
                    <select value={selectedId || ''} onChange={e => select(e.target.value)} aria-label="Escolher funil" disabled={!funnels.length}
                        className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-800">
                        {!funnels.length && <option value="">Nenhum funil</option>}
                        {funnels.map(f => <option key={f.id} value={f.id}>{f.is_default ? '⭐ ' : ''}{f.name}{f.is_active ? '' : ' (desligado)'}</option>)}
                    </select>
                    {newButton}
                </div>

                {loading ? (
                    <div className="flex flex-1 items-center justify-center py-24"><Loader2 className="w-8 h-8 animate-spin text-emerald-600" /></div>
                ) : !funnel ? (
                    <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 py-20 text-center">
                        <span className="flex h-20 w-20 items-center justify-center rounded-3xl bg-emerald-100 text-emerald-600"><Workflow className="w-10 h-10" /></span>
                        <div>
                            <h2 className="text-xl font-extrabold text-slate-900">Monte seu primeiro funil de venda</h2>
                            <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">Mensagens, fotos, vídeos e a sua voz, na ordem certa. Quando o cliente tiver dúvida, a IA responde.</p>
                        </div>
                        {newButton}
                    </div>
                ) : (
                    <>
                        {header}
                        <div className="flex-1 px-3 py-5 sm:px-5" style={{ backgroundImage: 'radial-gradient(#d8dee9 1px, transparent 1px)', backgroundSize: '22px 22px' }}>
                            {!editor || !flow ? (
                                <div className="flex justify-center py-20"><Loader2 className="w-7 h-7 animate-spin text-emerald-600" /></div>
                            ) : (
                                <EditorContext.Provider value={editor}>
                                    <div className="mx-auto max-w-xl pb-40">
                                        {!funnel.is_active && flow.steps.length > 0 && (
                                            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
                                                <span><strong>Rascunho.</strong> {problemList.length ? `${problemList.length === 1 ? 'Falta 1 ajuste' : `Faltam ${problemList.length} ajustes`} para poder ligar.` : 'Está tudo completo: pode ligar.'}</span>
                                                <button type="button" onClick={() => (problemList.length ? showProblem() : void toggleActive())} className="rounded-lg bg-amber-600 px-3 py-1.5 font-bold text-white hover:bg-amber-700">
                                                    {problemList.length ? 'Mostrar o que falta' : 'Ligar funil'}
                                                </button>
                                            </div>
                                        )}
                                        <div className="rounded-2xl bg-gradient-to-br from-emerald-600 to-teal-600 p-4 text-white shadow-sm">
                                            <p className="flex items-center gap-2 text-sm font-bold"><Zap className="w-4 h-4" /> Quando este funil começa</p>
                                            <ul className="mt-1.5 space-y-0.5 text-xs text-emerald-50">
                                                <li>{funnel.is_default ? '✔ Quando um cliente novo manda a primeira mensagem.' : '○ Para começar com todo cliente novo, marque como Principal ⭐.'}</li>
                                                <li>✔ Quando o cliente se interessa pelo produto de uma campanha chamada “{funnel.name}”.</li>
                                            </ul>
                                        </div>
                                        <FlowList listRef={null} />
                                        {flow.loose.length > 0 && (
                                            <div className="mt-8 rounded-2xl border border-dashed border-slate-300 bg-white p-4">
                                                <p className="text-sm font-bold text-slate-800">Blocos soltos (não são enviados)</p>
                                                <p className="mb-2 text-xs text-slate-500">Eles não estavam ligados a nada. Coloque no final ou apague.</p>
                                                {flow.loose.map(step => (
                                                    <div key={step.id} className="flex items-center gap-2 border-t border-slate-100 py-2 text-xs">
                                                        <span className="font-semibold text-slate-700">{STEP_CONFIG[step.type].label}</span>
                                                        <span className="flex-1 truncate text-slate-400">{step.content || step.question}</span>
                                                        <button type="button" className="font-bold text-emerald-700"
                                                            onClick={() => change(f => (locate(f, step.id) || !findStep(f.loose, step.id) ? f : insertStep(removeStep(f, step.id), null, f.steps.length, step)))}>
                                                            Colocar no final
                                                        </button>
                                                        <button type="button" aria-label="Apagar bloco solto" className="text-slate-400 hover:text-rose-600" onClick={() => change(f => removeStep(f, step.id))}><Trash2 className="w-3.5 h-3.5" /></button>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                </EditorContext.Provider>
                            )}
                        </div>
                    </>
                )}
            </div>

            {editor && funnel && (
                <EditorContext.Provider value={editor}>
                    <aside className="sticky top-0 hidden h-screen w-[340px] shrink-0 self-start border-l border-slate-200 bg-white px-3 py-4 xl:block">
                        <PhonePreview key={funnel.id} name={funnel.name} />
                    </aside>
                    {phoneOpen && (
                        <div className="fixed inset-0 z-[125] flex flex-col bg-slate-100 p-3 xl:hidden">
                            <button type="button" onClick={() => setPhoneOpen(false)} className="mb-2 ml-auto inline-flex items-center gap-1 rounded-full bg-white px-3 py-1.5 text-xs font-bold text-slate-700 shadow-sm">
                                <X className="w-4 h-4" /> Fechar
                            </button>
                            <div className="min-h-0 flex-1"><PhonePreview key={funnel.id} name={funnel.name} /></div>
                        </div>
                    )}
                </EditorContext.Provider>
            )}

            {picking && <TemplatePicker busy={creating} onClose={() => setPicking(false)} onCreate={fromTemplate} />}
        </div>
    )
}
