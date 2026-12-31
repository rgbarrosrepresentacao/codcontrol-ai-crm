'use client'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Lightbulb, Loader2 } from 'lucide-react'
import { PageShell, PageHeader, EmptyState, cardClass, buttonClass } from '@/components/ui/page'
import { IDEA_MAX, IDEA_STATUS, type IdeaStatus } from '@/services/ideas/rules'
import { cn } from '@/lib/utils'

interface Idea { id: string; client: string; message: string; status: IdeaStatus; reply: string | null; created_at: string }

const inputClass = 'bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20'

export default function AdminIdeiasPage() {
    const [ideas, setIdeas] = useState<Idea[]>([])
    const [loading, setLoading] = useState(true)
    const [failed, setFailed] = useState('')

    useEffect(() => {
        void (async () => {
            const res = await fetch('/api/ideas?todas=1')
            const data = await res.json().catch(() => ({}))
            if (!res.ok) setFailed(data.error || 'Não consegui carregar as ideias.')
            else setIdeas(data.ideas || [])
            setLoading(false)
        })()
    }, [])

    return (
        <PageShell className="max-w-3xl">
            <PageHeader title="Ideias dos clientes" description="Marque o andamento e responda. O cliente vê a resposta na tela dele e recebe um aviso no aplicativo." />
            {loading ? (
                <div className="h-40 flex items-center justify-center"><Loader2 className="w-6 h-6 text-emerald-600 animate-spin" /></div>
            ) : failed ? (
                <EmptyState icon={<Lightbulb className="w-5 h-5" />} title="Ainda não está disponível">{failed}</EmptyState>
            ) : !ideas.length ? (
                <EmptyState icon={<Lightbulb className="w-5 h-5" />} title="Nenhuma ideia ainda">Quando um cliente mandar, ela aparece aqui e você recebe o aviso no WhatsApp.</EmptyState>
            ) : (
                <div className="space-y-3">{ideas.map(idea => <IdeaCard key={idea.id} idea={idea} />)}</div>
            )}
        </PageShell>
    )
}

function IdeaCard({ idea }: { idea: Idea }) {
    const [status, setStatus] = useState<IdeaStatus>(idea.status)
    const [reply, setReply] = useState(idea.reply || '')
    const [busy, setBusy] = useState(false)

    async function save() {
        setBusy(true)
        const res = await fetch(`/api/ideas/${idea.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status, reply }) })
        const data = await res.json().catch(() => ({}))
        setBusy(false)
        if (!res.ok) toast.error(data.error || 'Não consegui salvar.')
        else toast.success('Salvo.')
    }

    return (
        <div className={cn(cardClass, 'p-4 space-y-3')}>
            <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold text-slate-900 truncate">{idea.client}</p>
                <span className="text-xs text-slate-400 shrink-0">{new Date(idea.created_at).toLocaleDateString('pt-BR')}</span>
            </div>
            <p className="text-sm text-slate-800 whitespace-pre-wrap break-words">{idea.message}</p>
            <textarea className={cn(inputClass, 'w-full min-h-16')} placeholder="Resposta para o cliente (opcional)" aria-label="Resposta" value={reply} maxLength={IDEA_MAX} onChange={e => setReply(e.target.value)} />
            <div className="flex flex-wrap items-center gap-2">
                <select className={cn(inputClass, 'h-10')} aria-label="Andamento" value={status} onChange={e => setStatus(e.target.value as IdeaStatus)}>
                    {Object.entries(IDEA_STATUS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
                <button type="button" className={cn(buttonClass.primary, 'h-10')} disabled={busy} onClick={save}>
                    {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null} Salvar
                </button>
            </div>
        </div>
    )
}
