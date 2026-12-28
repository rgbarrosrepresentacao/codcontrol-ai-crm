'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { Copy, Loader2, MessageCircle } from 'lucide-react'
import { Card, buttonClass } from '@/components/ui/page'
import { cn } from '@/lib/utils'

interface DirectAccount { id: string; username: string | null; on: boolean; aiOn: boolean; sourceInstanceId: string | null; offCampaignIds: string[] }
interface Direct {
    available: boolean
    accounts?: DirectAccount[]
    numbers?: { id: string; name: string; products: Product[] }[]
    setup?: { webhookUrl: string; verifyToken: string | null } | null
}

const CONNECT_URL = '/api/social/instagram/connect?direct=1'

interface Product { id: string; name: string }

function Products({ list, off, busy, onChange }: { list?: Product[]; off: string[]; busy: boolean; onChange: (off: string[]) => void }) {
    if (!list) return null
    return (
        <div className="rounded-lg bg-slate-50 px-3 py-2 space-y-1">
            <p className="text-sm font-medium text-slate-700">Produtos que a IA vende no Direct</p>
            {list.length === 0 && <p className="text-sm text-slate-500">Esse número não tem campanha ligada.</p>}
            {list.map(p => (
                <label key={p.id} className="flex items-center gap-2 text-sm text-slate-700">
                    <input type="checkbox" className="w-4 h-4 accent-emerald-600" checked={!off.includes(p.id)} disabled={busy}
                        onChange={e => onChange(e.target.checked ? off.filter(id => id !== p.id) : [...off, p.id])} />
                    {p.name}
                </label>
            ))}
            <p className="text-xs text-slate-500">
                A IA só oferece os produtos marcados, e os botões mudam junto. Campanha nova já entra marcada. Para criar ou mudar um produto, vá em <Link href="/dashboard/ia/campanhas" className="underline">Campanhas</Link>.
            </p>
        </div>
    )
}

/** "IA no Direct": só aparece para quem já pode usar (até a Meta aprovar, só o dono do CodControl). */
export function DirectCard() {
    const [data, setData] = useState<Direct | null>(null)
    const [version, setVersion] = useState(0)
    const [busy, setBusy] = useState(false)

    useEffect(() => {
        let alive = true
        fetch('/api/social/direct', { cache: 'no-store' })
            .then(res => (res.ok ? res.json() : null))
            .then(json => { if (alive) setData(prev => json || prev || { available: false }) })
            .catch(() => { if (alive) setData(prev => prev || { available: false }) })
        return () => { alive = false }
    }, [version])

    if (!data) return <p className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="w-4 h-4 animate-spin" /> Carregando…</p>
    if (!data.available) return <p className="text-sm text-slate-500">A IA no Direct ainda não está liberada para a sua conta.</p>
    const accounts = data.accounts || []
    const numbers = data.numbers || []

    const send = async (init: RequestInit & { url?: string }, done: string) => {
        setBusy(true)
        try {
            const res = await fetch(init.url || '/api/social/direct', { headers: { 'Content-Type': 'application/json' }, ...init })
            const json = await res.json().catch(() => ({}))
            if (!res.ok) throw new Error(json.error || 'Não consegui salvar.')
            if (json.warning) toast.warning(json.warning)
            else toast.success(done)
            setVersion(v => v + 1)
        } catch (err) {
            toast.error(err instanceof Error ? err.message : 'Não consegui salvar.')
        } finally {
            setBusy(false)
        }
    }

    const copy = (text: string) => navigator.clipboard.writeText(text).then(() => toast.success('Copiado.'))

    return (
        <Card className="space-y-4">
            <div>
                <h2 className="font-semibold text-slate-900 flex items-center gap-2">
                    <MessageCircle className="w-4 h-4" /> IA no Direct do Instagram
                    {busy && <Loader2 className="w-4 h-4 animate-spin text-slate-400" />}
                </h2>
                <p className="text-sm text-slate-500 mt-1">
                    A IA responde o Direct como responde no WhatsApp, por escrito. O Instagram só deixa responder até 24 horas depois da última mensagem da cliente.
                </p>
            </div>

            {accounts.map(a => (
                <div key={a.id} className="rounded-lg border border-slate-200 p-3 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-medium text-slate-900">
                            @{a.username} <span className={cn('font-normal', a.on ? 'text-emerald-700' : 'text-slate-400')}>· {a.on ? 'ligado' : 'desligado'}</span>
                        </span>
                        {a.on ? (
                            <button className="text-xs text-slate-500 hover:text-rose-600" disabled={busy}
                                onClick={() => { if (confirm('Desligar o Direct? As conversas continuam no CRM.')) void send({ url: `/api/social/direct?id=${a.id}`, method: 'DELETE' }, 'Direct desligado.') }}>
                                Desligar
                            </button>
                        ) : <a href={CONNECT_URL} className={buttonClass.secondary}>Ligar de novo</a>}
                    </div>
                    {a.on && (
                        <>
                            <label className="block">
                                <span className="text-sm text-slate-700">Usar os produtos e o jeito de atender do número</span>
                                <select
                                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                                    value={a.sourceInstanceId || ''}
                                    disabled={busy}
                                    onChange={e => void send({ method: 'PATCH', body: JSON.stringify({ id: a.id, sourceInstanceId: e.target.value }) }, 'Salvo.')}
                                >
                                    {!a.sourceInstanceId && <option value="">Escolha um número</option>}
                                    {numbers.map(n => <option key={n.id} value={n.id}>{n.name}</option>)}
                                </select>
                            </label>
                            <Products list={numbers.find(n => n.id === a.sourceInstanceId)?.products} off={a.offCampaignIds} busy={busy}
                                onChange={off => void send({ method: 'PATCH', body: JSON.stringify({ id: a.id, offCampaignIds: off }) }, 'Salvo.')} />
                            <div className="flex flex-wrap items-center gap-2">
                                <button type="button" className={buttonClass.secondary} disabled={busy}
                                    onClick={() => void send({ method: 'POST', body: JSON.stringify({ id: a.id }) }, 'Botões atualizados.')}>
                                    Atualizar botões do Direct
                                </button>
                                <span className="text-xs text-slate-500">Põe um botão por produto marcado (até 4) para a cliente tocar ao abrir a conversa. Use depois de mudar uma campanha.</span>
                            </div>
                            <label className="flex items-center gap-2 text-sm text-slate-700">
                                <input type="checkbox" className="w-4 h-4 accent-emerald-600" checked={a.aiOn} disabled={busy}
                                    onChange={e => void send({ method: 'PATCH', body: JSON.stringify({ id: a.id, aiOn: e.target.checked }) }, e.target.checked ? 'A IA vai responder.' : 'A IA não responde mais no Direct.')} />
                                A IA responde sozinha
                            </label>
                        </>
                    )}
                </div>
            ))}

            {accounts.length === 0 && <a href={CONNECT_URL} className={buttonClass.primary}>Ligar IA no Direct</a>}

            {data.setup && (
                <details className="text-sm text-slate-600">
                    <summary className="cursor-pointer">Configuração no painel da Meta (só você vê)</summary>
                    <div className="mt-2 space-y-2">
                        {[{ label: 'URL de retorno de chamada', value: data.setup.webhookUrl }, { label: 'Verificar token', value: data.setup.verifyToken || '' }].map(f => (
                            <div key={f.label}>
                                <p className="text-xs text-slate-500">{f.label}</p>
                                <div className="flex items-center gap-2">
                                    <code className="text-xs bg-slate-50 border border-slate-200 rounded px-2 py-1 break-all">{f.value}</code>
                                    <button type="button" aria-label="Copiar" onClick={() => copy(f.value)} className="text-slate-500"><Copy className="w-4 h-4" /></button>
                                </div>
                            </div>
                        ))}
                        <p className="text-xs text-slate-500">Depois, marque os campos <b>messages</b> e <b>messaging_postbacks</b>.</p>
                    </div>
                </details>
            )}
        </Card>
    )
}
