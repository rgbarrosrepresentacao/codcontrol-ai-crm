'use client'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Loader2, FileText, ExternalLink, ChevronDown, ChevronUp } from 'lucide-react'
import { PageShell, PageHeader, EmptyState, StatCard, cardClass, buttonClass } from '@/components/ui/page'
import { cn } from '@/lib/utils'
import { STATUS_LABEL, PAGES_DOMAIN, canMoveStatus, type PageOrderStatus } from '@/services/sales-pages/rules'

interface Customer { id: string; name: string | null; email: string | null }
interface Order {
    id: string; kind: 'pagina' | 'ajuste'; product_name: string; description: string | null; highlights: string | null; style: string | null
    cta_type: 'whatsapp' | 'link'; whatsapp: string | null; checkout_url: string | null; desired_slug: string | null; photos: string[]
    status: PageOrderStatus; price_micros: number; paid_at: string | null; delivered_at: string | null; admin_note: string | null
    created_at: string; customer: Customer | null
}
interface Page { id: string; slug: string; title: string; status: 'no_ar' | 'fora_do_ar'; url: string; visits: number; whatsapp_clicks: number; checkout_clicks: number; customer: Customer | null }

const brl = (reais: number) => reais.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const NEXT: PageOrderStatus[] = ['na_fila', 'em_producao', 'pronta', 'cancelado']
const STATUS_TONE: Record<PageOrderStatus, string> = {
    aguardando_pagamento: 'bg-amber-50 text-amber-700', na_fila: 'bg-slate-100 text-slate-700', em_producao: 'bg-sky-50 text-sky-700',
    pronta: 'bg-emerald-50 text-emerald-700', cancelado: 'bg-rose-50 text-rose-700',
}

function daysSince(iso: string | null): number {
    return iso ? Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000) : 0
}

export default function AdminPaginasPage() {
    const [data, setData] = useState<{ orders: Order[]; pages: Page[] } | null>(null)
    const [loading, setLoading] = useState(true)
    const [open, setOpen] = useState<string | null>(null)
    const [busy, setBusy] = useState<string | null>(null)
    const [notes, setNotes] = useState<Record<string, string>>({})

    const load = async () => {
        setLoading(true)
        try {
            const res = await fetch('/api/admin/paginas', { cache: 'no-store' })
            const json = await res.json()
            if (!res.ok) throw new Error(json.error || 'Erro')
            setData(json)
        } catch (err) {
            toast.error(err instanceof Error ? err.message : 'Não consegui carregar.')
        } finally {
            setLoading(false)
        }
    }
    useEffect(() => { load() }, [])

    const patch = async (key: string, body: Record<string, unknown>, ok: string) => {
        setBusy(key)
        try {
            const res = await fetch('/api/admin/paginas', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
            const json = await res.json()
            if (!res.ok) throw new Error(json.error || 'Erro')
            toast.success(ok)
            await load()
        } catch (err) {
            toast.error(err instanceof Error ? err.message : 'Não consegui salvar.')
        } finally {
            setBusy(null)
        }
    }

    const setStatus = (o: Order, to: PageOrderStatus) => {
        if (to === 'cancelado' && !confirm(`Cancelar o pedido "${o.product_name}"? ${o.paid_at ? `${brl(o.price_micros / 1_000_000)} voltam para o saldo do cliente.` : ''}`)) return
        patch(o.id, { orderId: o.id, status: to, note: notes[o.id] ?? o.admin_note ?? null }, `Pedido: ${STATUS_LABEL[to]}.`)
    }

    if (loading && !data) return <PageShell><div className="flex items-center gap-2 text-slate-500"><Loader2 className="w-4 h-4 animate-spin" /> Carregando…</div></PageShell>
    if (!data) return <PageShell><p className="text-slate-500">Não consegui carregar. Atualize a página.</p></PageShell>

    const waiting = data.orders.filter(o => o.status === 'na_fila' || o.status === 'em_producao')
    const late = waiting.filter(o => daysSince(o.paid_at) >= 3).length
    const earned = data.orders.filter(o => o.status !== 'cancelado').reduce((s, o) => s + o.price_micros, 0) / 1_000_000

    return (
        <PageShell>
            <PageHeader title="Pedidos de página" description={`Pedidos pagos pelos clientes. Para criar, me mande no Claude: "tem pedido de página". As páginas ficam em ${PAGES_DOMAIN}.`} />

            <div className="grid gap-3 grid-cols-2 md:grid-cols-4">
                <StatCard label="Para fazer" value={waiting.length} tone={waiting.length ? 'amber' : 'slate'} />
                <StatCard label="Há 3 dias ou mais" value={late} tone={late ? 'rose' : 'slate'} />
                <StatCard label="Páginas no ar" value={data.pages.filter(p => p.status === 'no_ar').length} />
                <StatCard label="Vendido" value={brl(earned)} tone="emerald" />
            </div>

            {data.orders.length === 0 && <EmptyState icon={<FileText className="w-6 h-6" />} title="Nenhum pedido pago ainda">Quando um cliente pagar, aparece aqui e você recebe aviso no WhatsApp.</EmptyState>}

            <div className="space-y-2">
                {data.orders.map(o => {
                    const expanded = open === o.id
                    return (
                        <div key={o.id} className={cn(cardClass, 'p-4')}>
                            <button className="w-full flex items-center gap-3 justify-between text-left" onClick={() => setOpen(expanded ? null : o.id)}>
                                <div className="min-w-0">
                                    <p className="font-medium text-slate-900 truncate">{o.kind === 'ajuste' ? 'Ajuste · ' : ''}{o.product_name}</p>
                                    <p className="text-xs text-slate-500 truncate">{o.customer?.name || 'Cliente'} · {o.customer?.email || '—'} · pago em {o.paid_at ? new Date(o.paid_at).toLocaleDateString('pt-BR') : '—'} · {brl(o.price_micros / 1_000_000)}</p>
                                </div>
                                <span className="flex items-center gap-2 shrink-0">
                                    <span className={cn('text-xs font-medium rounded-full px-2.5 py-1', STATUS_TONE[o.status])}>{STATUS_LABEL[o.status]}</span>
                                    {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                                </span>
                            </button>
                            {expanded && (
                                <div className="mt-4 space-y-3 text-sm">
                                    <dl className="grid gap-2 sm:grid-cols-[160px_1fr]">
                                        <dt className="text-slate-500">Endereço</dt><dd>{o.desired_slug ? `${PAGES_DOMAIN}/${o.desired_slug}` : '—'}</dd>
                                        <dt className="text-slate-500">Botão</dt><dd>{o.cta_type === 'whatsapp' ? `WhatsApp ${o.whatsapp || '—'}` : (o.checkout_url || '—')}</dd>
                                        <dt className="text-slate-500">Sobre o produto</dt><dd className="whitespace-pre-wrap">{o.description || '—'}</dd>
                                        <dt className="text-slate-500">{o.kind === 'ajuste' ? 'O que mudar' : 'Destacar'}</dt><dd className="whitespace-pre-wrap">{o.highlights || '—'}</dd>
                                        <dt className="text-slate-500">Jeito da página</dt><dd className="whitespace-pre-wrap">{o.style || '—'}</dd>
                                    </dl>
                                    {o.photos.length > 0 && (
                                        <div className="flex flex-wrap gap-2">
                                            {o.photos.map(p => (
                                                <a key={p} href={p} target="_blank" rel="noreferrer" className="w-20 h-20 rounded-lg overflow-hidden border border-slate-200">
                                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                                    <img src={p} alt="" className="w-full h-full object-cover" />
                                                </a>
                                            ))}
                                        </div>
                                    )}
                                    <label className="block">
                                        <span className="text-slate-500">Recado para o cliente (aparece no painel dele)</span>
                                        <input className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" value={notes[o.id] ?? o.admin_note ?? ''} maxLength={1000}
                                            onChange={e => setNotes({ ...notes, [o.id]: e.target.value })} />
                                    </label>
                                    <div className="flex flex-wrap gap-2">
                                        {NEXT.filter(to => canMoveStatus(o.status, to)).map(to => (
                                            <button key={to} disabled={busy === o.id} onClick={() => setStatus(o, to)} className={to === 'cancelado' ? cn(buttonClass.secondary, 'text-rose-600') : buttonClass.secondary}>
                                                {busy === o.id ? <Loader2 className="w-4 h-4 animate-spin" /> : null} {to === 'cancelado' ? 'Cancelar e devolver' : `Marcar: ${STATUS_LABEL[to]}`}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>
                    )
                })}
            </div>

            {data.pages.length > 0 && (
                <div className="space-y-2">
                    <h2 className="text-sm font-semibold text-slate-700">Páginas publicadas</h2>
                    {data.pages.map(p => (
                        <div key={p.id} className={cn(cardClass, 'p-4 flex flex-col sm:flex-row sm:items-center gap-3 justify-between')}>
                            <div className="min-w-0">
                                <p className="font-medium text-slate-900">{p.title} <span className="text-xs text-slate-500">· {p.customer?.name || 'Cliente'}</span></p>
                                <a href={p.url} target="_blank" rel="noreferrer" className="text-sm text-emerald-700 hover:underline inline-flex items-center gap-1">{p.url.replace('https://', '')} <ExternalLink className="w-3 h-3" /></a>
                                <p className="text-xs text-slate-500">{p.visits} visitas · {p.whatsapp_clicks + p.checkout_clicks} cliques em comprar</p>
                            </div>
                            <button disabled={busy === p.id} className={cn(buttonClass.secondary, p.status === 'no_ar' && 'text-rose-600')}
                                onClick={() => {
                                    if (p.status === 'no_ar' && !confirm(`Tirar do ar ${p.url}?`)) return
                                    patch(p.id, { pageId: p.id, pageStatus: p.status === 'no_ar' ? 'fora_do_ar' : 'no_ar' }, p.status === 'no_ar' ? 'Página fora do ar.' : 'Página de volta no ar.')
                                }}>
                                {p.status === 'no_ar' ? 'Tirar do ar' : 'Pôr no ar de novo'}
                            </button>
                        </div>
                    ))}
                </div>
            )}
        </PageShell>
    )
}
