'use client'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Copy, Loader2, MessageCircle, Trash2, UserPlus, Users } from 'lucide-react'
import { PageShell, PageHeader, EmptyState, cardClass, buttonClass } from '@/components/ui/page'
import { cn } from '@/lib/utils'
import type { MemberState } from '@/services/team/team'

interface Member { id: string; name: string; email: string | null; state: MemberState }

const STATE: Record<MemberState, { text: string; cls: string }> = {
    ativo: { text: 'Ativo', cls: 'bg-emerald-50 text-emerald-700' },
    convidado: { text: 'Aguardando entrar', cls: 'bg-amber-50 text-amber-700' },
    convite_vencido: { text: 'Convite vencido', cls: 'bg-slate-100 text-slate-600' },
}

const inputClass = 'bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 text-sm'

export default function EquipePage() {
    const [members, setMembers] = useState<Member[]>([])
    const [max, setMax] = useState(3)
    const [loading, setLoading] = useState(true)
    const [failed, setFailed] = useState('')
    const [name, setName] = useState('')
    const [busy, setBusy] = useState(false)
    const [invite, setInvite] = useState<{ name: string; link: string } | null>(null)

    // muda o número para carregar a lista de novo
    const [version, setVersion] = useState(0)
    const reload = () => setVersion(v => v + 1)

    useEffect(() => {
        void (async () => {
            const res = await fetch('/api/team')
            const data = await res.json().catch(() => ({}))
            if (!res.ok) setFailed(data.error || 'Não consegui carregar a equipe.')
            else { setMembers(data.members || []); setMax(data.max || 3); setFailed('') }
            setLoading(false)
        })()
    }, [version])

    async function createLink(url: string, body?: unknown) {
        setBusy(true)
        const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) })
        const data = await res.json().catch(() => ({}))
        setBusy(false)
        if (!res.ok) { toast.error(data.error || 'Não deu certo. Tente de novo.'); return }
        setInvite({ name: data.name, link: `${window.location.origin}/convite#${data.token}` })
        setName('')
        reload()
    }

    async function remove(m: Member) {
        if (!window.confirm(m.state === 'ativo' ? `Tirar ${m.name} da equipe? A pessoa perde o acesso na hora.` : `Cancelar o convite de ${m.name}?`)) return
        const res = await fetch(`/api/team/${m.id}`, { method: 'DELETE' })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) { toast.error(data.error || 'Não consegui remover.'); return }
        toast.success('Removido.')
        setInvite(null)
        reload()
    }

    async function copy(link: string) {
        try {
            await navigator.clipboard.writeText(link)
            toast.success('Link copiado.')
        } catch {
            toast.error('Não consegui copiar. Segure o dedo em cima do link para copiar.')
        }
    }

    const full = members.length >= max

    return (
        <PageShell className="max-w-3xl">
            <PageHeader title="Equipe" description={`Até ${max} pessoas atendendo junto com você, cada uma com o próprio e-mail e senha.`} />

            {loading ? (
                <div className="h-40 flex items-center justify-center"><Loader2 className="w-6 h-6 text-emerald-600 animate-spin" /></div>
            ) : failed ? (
                <EmptyState icon={<Users className="w-5 h-5" />} title="A equipe ainda não está disponível">{failed}</EmptyState>
            ) : (
                <>
                    <div className={cn(cardClass, 'p-4 text-sm text-slate-600 space-y-1')}>
                        <p><b className="text-slate-900">A pessoa vê:</b> o Chat ao Vivo (responder, assumir, devolver para a IA, registrar venda), a Agenda e os avisos de mensagem.</p>
                        <p><b className="text-slate-900">A pessoa não vê:</b> seu dinheiro, pedidos, produtos, campanhas, chaves do WhatsApp nem suas configurações.</p>
                    </div>

                    <form
                        className={cn(cardClass, 'p-4 flex flex-col sm:flex-row gap-2')}
                        onSubmit={e => { e.preventDefault(); void createLink('/api/team', { name }) }}
                    >
                        <input className={cn(inputClass, 'flex-1')} placeholder="Nome de quem vai atender" value={name} maxLength={60} onChange={e => setName(e.target.value)} disabled={full} />
                        <button type="submit" className={cn(buttonClass.primary, 'h-10 justify-center')} disabled={busy || full || name.trim().length < 2}>
                            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />} Criar convite
                        </button>
                    </form>
                    {full && <p className="text-xs text-slate-500">Você já tem {max} atendentes. Remova um para convidar outro.</p>}

                    {invite && (
                        <div className={cn(cardClass, 'p-4 space-y-3 border-emerald-200')}>
                            <p className="font-semibold text-slate-900">Mande este link para {invite.name}</p>
                            <p className="text-xs text-slate-500">A pessoa abre, cria a senha e já entra. O link vale por 7 dias, só uma vez, e aparece só agora.</p>
                            <p className="text-xs break-all bg-slate-50 border border-slate-200 rounded-lg p-2 text-slate-700 select-all">{invite.link}</p>
                            <div className="flex flex-wrap gap-2">
                                <button type="button" className={buttonClass.primary} onClick={() => copy(invite.link)}><Copy className="w-4 h-4" /> Copiar link</button>
                                <a className={buttonClass.secondary} target="_blank" rel="noopener noreferrer"
                                    href={`https://wa.me/?text=${encodeURIComponent(`Oi, ${invite.name}! Entre por este link para atender os clientes comigo no CodControl (vale 7 dias): ${invite.link}`)}`}>
                                    <MessageCircle className="w-4 h-4" /> Mandar no WhatsApp
                                </a>
                            </div>
                        </div>
                    )}

                    {!members.length ? (
                        <EmptyState icon={<Users className="w-5 h-5" />} title="Só você atende por enquanto">Escreva o nome acima e mande o link para quem vai te ajudar.</EmptyState>
                    ) : (
                        <div className={cn(cardClass, 'divide-y divide-slate-100')}>
                            {members.map(m => (
                                <div key={m.id} className="p-4 flex flex-wrap items-center gap-3">
                                    <div className="flex-1 min-w-[10rem]">
                                        <p className="text-sm font-semibold text-slate-900">{m.name}</p>
                                        {m.email && <p className="text-xs text-slate-500">{m.email}</p>}
                                    </div>
                                    <span className={cn('text-[11px] font-medium rounded px-2 py-0.5', STATE[m.state].cls)}>{STATE[m.state].text}</span>
                                    {m.state !== 'ativo' && (
                                        <button type="button" className="text-xs font-medium text-emerald-700 hover:underline" disabled={busy} onClick={() => createLink(`/api/team/${m.id}`)}>Link novo</button>
                                    )}
                                    <button type="button" className="inline-flex items-center gap-1 text-xs font-medium text-rose-600 hover:underline" onClick={() => remove(m)}>
                                        <Trash2 className="w-3.5 h-3.5" /> Remover
                                    </button>
                                </div>
                            ))}
                        </div>
                    )}
                </>
            )}
        </PageShell>
    )
}
