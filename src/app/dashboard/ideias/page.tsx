'use client'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Lightbulb, Loader2, Send } from 'lucide-react'
import { PageShell, PageHeader, EmptyState, cardClass, buttonClass } from '@/components/ui/page'
import { IDEA_MAX, IDEA_MIN, IDEA_STATUS, type IdeaStatus } from '@/services/ideas/rules'
import { cn } from '@/lib/utils'

interface Idea { id: string; message: string; status: IdeaStatus; reply: string | null; created_at: string }

const BADGE: Record<IdeaStatus, string> = {
    nova: 'bg-slate-100 text-slate-600',
    analisando: 'bg-amber-50 text-amber-700',
    vou_fazer: 'bg-sky-50 text-sky-700',
    feito: 'bg-emerald-50 text-emerald-700',
    nao_agora: 'bg-slate-100 text-slate-500',
}

export default function IdeiasPage() {
    const [ideas, setIdeas] = useState<Idea[]>([])
    const [loading, setLoading] = useState(true)
    const [failed, setFailed] = useState('')
    const [text, setText] = useState('')
    const [busy, setBusy] = useState(false)

    useEffect(() => {
        void (async () => {
            const res = await fetch('/api/ideas')
            const data = await res.json().catch(() => ({}))
            if (!res.ok) setFailed(data.error || 'Não consegui carregar as ideias.')
            else setIdeas(data.ideas || [])
            setLoading(false)
        })()
    }, [])

    async function send() {
        setBusy(true)
        const res = await fetch('/api/ideas', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: text }) })
        const data = await res.json().catch(() => ({}))
        setBusy(false)
        if (!res.ok) { toast.error(data.error || 'Não deu certo. Tente de novo.'); return }
        setIdeas(list => [data.idea, ...list])
        setText('')
        toast.success('Ideia enviada. Obrigado!')
    }

    return (
        <PageShell className="max-w-3xl">
            <PageHeader title="Dar uma ideia" description="O que deixaria o CodControl melhor para você? Escreva aqui: chega direto para quem faz o sistema." />

            {loading ? (
                <div className="h-40 flex items-center justify-center"><Loader2 className="w-6 h-6 text-emerald-600 animate-spin" /></div>
            ) : failed ? (
                <EmptyState icon={<Lightbulb className="w-5 h-5" />} title="Ainda não está disponível">{failed}</EmptyState>
            ) : (
                <>
                    <form className={cn(cardClass, 'p-4 space-y-3')} onSubmit={e => { e.preventDefault(); void send() }}>
                        <textarea
                            className="w-full min-h-28 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
                            placeholder="Ex.: queria receber um aviso quando o estoque de um produto estiver acabando."
                            aria-label="Sua ideia"
                            value={text}
                            maxLength={IDEA_MAX}
                            onChange={e => setText(e.target.value)}
                        />
                        <div className="flex items-center justify-between gap-3">
                            <span className="text-xs text-slate-400">{text.length}/{IDEA_MAX}</span>
                            <button type="submit" className={cn(buttonClass.primary, 'h-10')} disabled={busy || text.trim().length < IDEA_MIN}>
                                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Enviar ideia
                            </button>
                        </div>
                    </form>

                    {!ideas.length ? (
                        <EmptyState icon={<Lightbulb className="w-5 h-5" />} title="Você ainda não mandou nenhuma ideia">Quando mandar, ela aparece aqui com o andamento e a resposta.</EmptyState>
                    ) : (
                        <div className={cn(cardClass, 'divide-y divide-slate-100')}>
                            {ideas.map(idea => (
                                <div key={idea.id} className="p-4 space-y-2">
                                    <div className="flex items-center justify-between gap-2">
                                        <span className={cn('text-[11px] font-medium rounded px-2 py-0.5', BADGE[idea.status])}>{IDEA_STATUS[idea.status]}</span>
                                        <span className="text-xs text-slate-400">{new Date(idea.created_at).toLocaleDateString('pt-BR')}</span>
                                    </div>
                                    <p className="text-sm text-slate-800 whitespace-pre-wrap break-words">{idea.message}</p>
                                    {idea.reply && (
                                        <p className="text-sm text-slate-700 whitespace-pre-wrap break-words bg-emerald-50/60 border border-emerald-100 rounded-lg p-3">
                                            <b className="text-emerald-800">Resposta: </b>{idea.reply}
                                        </p>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}
                </>
            )}
        </PageShell>
    )
}
