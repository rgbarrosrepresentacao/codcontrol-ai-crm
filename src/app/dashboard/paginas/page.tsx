'use client'
import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { Loader2, FileText, Plus, Copy, ExternalLink, ImagePlus, X, Wallet, Wrench, Clock, CheckCircle2 } from 'lucide-react'
import { PageShell, PageHeader, Card, EmptyState, cardClass, buttonClass } from '@/components/ui/page'
import { cn } from '@/lib/utils'
import { slugify, STATUS_LABEL, PAGES_DOMAIN, DELIVERY_DAYS, type PageOrderStatus } from '@/services/sales-pages/rules'

interface Order {
    id: string; kind: 'pagina' | 'ajuste'; product_name: string; desired_slug: string | null
    status: PageOrderStatus; price_micros: number; created_at: string; paid_at: string | null; admin_note: string | null
}
interface SalesPage {
    id: string; slug: string; title: string; status: 'no_ar' | 'fora_do_ar'; url: string
    visits: number; whatsapp_clicks: number; checkout_clicks: number
}
interface Product { id: string; name: string; description: string | null; regular_price: number | null; promo_price: number | null; sale_mode: string | null; checkout_url: string | null }
interface Overview { orders: Order[]; pages: SalesPage[]; balanceMicros: number; products: Product[]; prices: { page: number; adjust: number } }

const brl = (reais: number) => reais.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const inputClass = 'w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500'

const STATUS_TONE: Record<PageOrderStatus, string> = {
    aguardando_pagamento: 'bg-amber-50 text-amber-700',
    na_fila: 'bg-slate-100 text-slate-700',
    em_producao: 'bg-sky-50 text-sky-700',
    pronta: 'bg-emerald-50 text-emerald-700',
    cancelado: 'bg-rose-50 text-rose-700',
}

const PAY_MESSAGE: Record<string, string> = {
    pago: 'Pedido pago! Ele já está na fila.',
    saldo_insuficiente: 'Pedido salvo, mas falta saldo. Recarregue em Créditos e clique em "Pagar agora".',
    ja_pago: 'Esse pedido já estava pago.',
    erro: 'Pedido salvo, mas o pagamento falhou. Tente "Pagar agora" daqui a pouco.',
}

async function uploadPhoto(file: File): Promise<string> {
    const form = new FormData()
    form.append('file', file)
    const res = await fetch('/api/paginas/fotos', { method: 'POST', body: form })
    const json = await res.json()
    if (!res.ok) throw new Error(json.error || 'Não consegui subir a foto.')
    return json.url as string
}

function PhotoPicker({ photos, setPhotos }: { photos: string[]; setPhotos: (p: string[]) => void }) {
    const [uploading, setUploading] = useState(false)
    const onFiles = async (files: FileList | null) => {
        if (!files?.length) return
        setUploading(true)
        const next = [...photos]
        for (const f of Array.from(files).slice(0, 12 - photos.length)) {
            try { next.push(await uploadPhoto(f)) } catch (err) { toast.error(err instanceof Error ? err.message : 'Erro na foto.') }
        }
        setPhotos(next)
        setUploading(false)
    }
    return (
        <div>
            <div className="flex flex-wrap gap-2">
                {photos.map(p => (
                    <div key={p} className="relative w-20 h-20 rounded-lg overflow-hidden border border-slate-200">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={p} alt="" className="w-full h-full object-cover" />
                        <button type="button" aria-label="Tirar foto" onClick={() => setPhotos(photos.filter(x => x !== p))} className="absolute top-1 right-1 bg-white/90 rounded-full p-0.5"><X className="w-3 h-3" /></button>
                    </div>
                ))}
                {photos.length < 12 && (
                    <label className="w-20 h-20 rounded-lg border border-dashed border-slate-300 flex flex-col items-center justify-center text-xs text-slate-500 cursor-pointer hover:bg-slate-50">
                        {uploading ? <Loader2 className="w-5 h-5 animate-spin" /> : <ImagePlus className="w-5 h-5" />}
                        <span className="mt-1">Foto</span>
                        <input type="file" accept="image/jpeg,image/png,image/webp" multiple className="hidden" disabled={uploading} onChange={e => { onFiles(e.target.files); e.target.value = '' }} />
                    </label>
                )}
            </div>
            <p className="text-xs text-slate-500 mt-1">Até 12 fotos (JPG, PNG ou WEBP, até 8 MB cada).</p>
        </div>
    )
}

function NewOrderForm({ data, onDone, onCancel }: { data: Overview; onDone: () => void; onCancel: () => void }) {
    const [productId, setProductId] = useState('')
    const [productName, setProductName] = useState('')
    const [description, setDescription] = useState('')
    const [highlights, setHighlights] = useState('')
    const [style, setStyle] = useState('')
    const [ctaType, setCtaType] = useState<'whatsapp' | 'link'>('whatsapp')
    const [whatsapp, setWhatsapp] = useState('')
    const [checkoutUrl, setCheckoutUrl] = useState('')
    const [slug, setSlug] = useState('')
    const [slugTouched, setSlugTouched] = useState(false)
    const [photos, setPhotos] = useState<string[]>([])
    const [sending, setSending] = useState(false)

    const pickProduct = (id: string) => {
        setProductId(id)
        const p = data.products.find(x => x.id === id)
        if (!p) return
        setProductName(p.name)
        if (!slugTouched) setSlug(slugify(p.name))
        const prices = [p.promo_price ? `Promoção: ${brl(Number(p.promo_price))}` : null, p.regular_price ? `Preço normal: ${brl(Number(p.regular_price))}` : null].filter(Boolean).join(' · ')
        if (!description) setDescription([p.description, prices].filter(Boolean).join('\n'))
        if (p.sale_mode === 'link' && p.checkout_url) { setCtaType('link'); setCheckoutUrl(p.checkout_url) }
    }

    const balance = data.balanceMicros / 1_000_000
    const enough = balance >= data.prices.page

    const submit = async () => {
        setSending(true)
        try {
            const res = await fetch('/api/paginas', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ productId: productId || null, productName, description, highlights, style, ctaType, whatsapp, checkoutUrl, desiredSlug: slug, photos }),
            })
            const json = await res.json()
            if (!res.ok) throw new Error(json.error || 'Não consegui enviar o pedido.')
            const msg = PAY_MESSAGE[json.payment] || 'Pedido salvo.'
            if (json.payment === 'pago') toast.success(msg); else toast.warning(msg)
            onDone()
        } catch (err) {
            toast.error(err instanceof Error ? err.message : 'Não consegui enviar o pedido.')
        } finally {
            setSending(false)
        }
    }

    return (
        <Card className="space-y-5">
            <div>
                <h2 className="font-semibold text-slate-900">Pedir página de venda</h2>
                <p className="text-sm text-slate-500 mt-1">A gente cria a página do jeito que você pedir e entrega no ar em até {DELIVERY_DAYS} dias. Valor: <strong>{brl(data.prices.page)}</strong>, descontado do seu saldo de créditos.</p>
            </div>

            {data.products.length > 0 && (
                <label className="block">
                    <span className="text-sm font-medium text-slate-700">Produto da sua ficha (opcional)</span>
                    <select className={cn(inputClass, 'mt-1')} value={productId} onChange={e => pickProduct(e.target.value)}>
                        <option value="">Escolher…</option>
                        {data.products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                </label>
            )}

            <label className="block">
                <span className="text-sm font-medium text-slate-700">Nome do produto</span>
                <input className={cn(inputClass, 'mt-1')} value={productName} maxLength={120} placeholder="Body Modelador DivaSlim"
                    onChange={e => { setProductName(e.target.value); if (!slugTouched) setSlug(slugify(e.target.value)) }} />
            </label>

            <label className="block">
                <span className="text-sm font-medium text-slate-700">Sobre o produto</span>
                <textarea className={cn(inputClass, 'mt-1 min-h-[110px]')} value={description} maxLength={4000}
                    placeholder="O que é, para quem é, preço, kits, formas de pagamento, prazo de entrega…" onChange={e => setDescription(e.target.value)} />
            </label>

            <label className="block">
                <span className="text-sm font-medium text-slate-700">O que quer destacar na página</span>
                <textarea className={cn(inputClass, 'mt-1 min-h-[80px]')} value={highlights} maxLength={3000}
                    placeholder="Paga só na entrega, afina a cintura na hora, entrega rápida…" onChange={e => setHighlights(e.target.value)} />
            </label>

            <label className="block">
                <span className="text-sm font-medium text-slate-700">Jeito da página (opcional)</span>
                <input className={cn(inputClass, 'mt-1')} value={style} maxLength={1500}
                    placeholder="Cores rosa e preto, visual elegante, link de uma página que você gosta…" onChange={e => setStyle(e.target.value)} />
            </label>

            <div>
                <span className="text-sm font-medium text-slate-700">Fotos do produto</span>
                <div className="mt-2"><PhotoPicker photos={photos} setPhotos={setPhotos} /></div>
            </div>

            <div>
                <span className="text-sm font-medium text-slate-700">Botão de comprar</span>
                <div className="mt-2 flex gap-2">
                    <button type="button" onClick={() => setCtaType('whatsapp')} className={cn(buttonClass.secondary, ctaType === 'whatsapp' && 'ring-2 ring-emerald-500')}>Abrir meu WhatsApp</button>
                    <button type="button" onClick={() => setCtaType('link')} className={cn(buttonClass.secondary, ctaType === 'link' && 'ring-2 ring-emerald-500')}>Link de pagamento</button>
                </div>
                {ctaType === 'whatsapp'
                    ? <input className={cn(inputClass, 'mt-2')} value={whatsapp} inputMode="tel" placeholder="(98) 99999-9999" onChange={e => setWhatsapp(e.target.value)} />
                    : <input className={cn(inputClass, 'mt-2')} value={checkoutUrl} placeholder="https://pay.kiwify.com.br/…" onChange={e => setCheckoutUrl(e.target.value)} />}
                {ctaType === 'whatsapp' && <p className="text-xs text-slate-500 mt-1">A cliente cai no WhatsApp com uma mensagem pronta, e a sua IA já sabe de qual produto ela veio.</p>}
            </div>

            <label className="block">
                <span className="text-sm font-medium text-slate-700">Endereço da página</span>
                <div className="mt-1 flex items-center rounded-lg border border-slate-200 focus-within:ring-2 focus-within:ring-emerald-500">
                    <span className="pl-3 text-sm text-slate-500 whitespace-nowrap">{PAGES_DOMAIN}/</span>
                    <input className="flex-1 min-w-0 py-2 pr-3 text-sm bg-transparent focus:outline-none" value={slug} maxLength={60}
                        onChange={e => { setSlugTouched(true); setSlug(slugify(e.target.value)) }} placeholder="body-modelador" />
                </div>
            </label>

            <div className={cn('rounded-lg px-3 py-2 text-sm flex items-center gap-2', enough ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800')}>
                <Wallet className="w-4 h-4 shrink-0" />
                {enough
                    ? <>Seu saldo: {brl(balance)}. Ao enviar, {brl(data.prices.page)} saem do saldo.</>
                    : <>Seu saldo é {brl(balance)}. O pedido fica salvo e você paga depois de <Link href="/dashboard/creditos" className="underline font-medium">recarregar</Link>.</>}
            </div>

            <div className="flex gap-2 justify-end">
                <button className={buttonClass.secondary} onClick={onCancel} disabled={sending}>Voltar</button>
                <button className={buttonClass.primary} onClick={submit} disabled={sending}>
                    {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />} {enough ? `Pedir e pagar ${brl(data.prices.page)}` : 'Salvar pedido'}
                </button>
            </div>
        </Card>
    )
}

function AdjustForm({ page, price, onDone, onCancel }: { page: SalesPage; price: number; onDone: () => void; onCancel: () => void }) {
    const [changes, setChanges] = useState('')
    const [photos, setPhotos] = useState<string[]>([])
    const [sending, setSending] = useState(false)
    const submit = async () => {
        setSending(true)
        try {
            const res = await fetch('/api/paginas/ajuste', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pageId: page.id, changes, photos }) })
            const json = await res.json()
            if (!res.ok) throw new Error(json.error || 'Não consegui enviar o pedido.')
            const msg = PAY_MESSAGE[json.payment] || 'Pedido salvo.'
            if (json.payment === 'pago') toast.success(msg); else toast.warning(msg)
            onDone()
        } catch (err) {
            toast.error(err instanceof Error ? err.message : 'Não consegui enviar o pedido.')
        } finally {
            setSending(false)
        }
    }
    return (
        <div className="mt-3 rounded-lg border border-slate-200 p-3 space-y-3 bg-slate-50/50">
            <p className="text-sm text-slate-600">Ajuste na página: <strong>{brl(price)}</strong>, descontado do saldo.</p>
            <textarea className={cn(inputClass, 'min-h-[80px] bg-white')} value={changes} maxLength={3000} placeholder="Trocar a foto principal, mudar o preço para R$ 129,90…" onChange={e => setChanges(e.target.value)} />
            <PhotoPicker photos={photos} setPhotos={setPhotos} />
            <div className="flex gap-2 justify-end">
                <button className={buttonClass.secondary} onClick={onCancel} disabled={sending}>Voltar</button>
                <button className={buttonClass.primary} onClick={submit} disabled={sending}>{sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wrench className="w-4 h-4" />} Pedir ajuste</button>
            </div>
        </div>
    )
}

export default function PaginasPage() {
    const [data, setData] = useState<Overview | null>(null)
    const [loading, setLoading] = useState(true)
    const [creating, setCreating] = useState(false)
    const [adjusting, setAdjusting] = useState<string | null>(null)
    const [paying, setPaying] = useState<string | null>(null)

    const load = async () => {
        setLoading(true)
        try {
            const res = await fetch('/api/paginas', { cache: 'no-store' })
            const json = await res.json()
            if (!res.ok) throw new Error(json.error || 'Erro')
            setData(json)
        } catch (err) {
            toast.error(err instanceof Error ? err.message : 'Não consegui carregar suas páginas.')
        } finally {
            setLoading(false)
        }
    }
    useEffect(() => { load() }, [])

    const payNow = async (id: string) => {
        setPaying(id)
        try {
            const res = await fetch(`/api/paginas/${id}/pagar`, { method: 'POST' })
            const json = await res.json()
            if (!res.ok) throw new Error(json.error || 'Erro')
            const msg = PAY_MESSAGE[json.payment] || 'Pronto.'
            if (json.payment === 'pago') toast.success(msg); else toast.warning(msg)
            await load()
        } catch (err) {
            toast.error(err instanceof Error ? err.message : 'Não consegui pagar.')
        } finally {
            setPaying(null)
        }
    }

    const openOrders = useMemo(() => (data?.orders || []).filter(o => o.status !== 'pronta' && o.status !== 'cancelado'), [data])

    if (loading && !data) return <PageShell><div className="flex items-center gap-2 text-slate-500"><Loader2 className="w-4 h-4 animate-spin" /> Carregando…</div></PageShell>
    if (!data) return <PageShell><p className="text-slate-500">Não consegui carregar suas páginas. Atualize a página.</p></PageShell>

    return (
        <PageShell>
            <PageHeader
                title="Páginas de venda"
                description={`A gente cria uma página profissional para o seu produto e entrega no ar em até ${DELIVERY_DAYS} dias, no endereço ${PAGES_DOMAIN}/seu-produto. Página: ${brl(data.prices.page)} · ajuste depois de pronta: ${brl(data.prices.adjust)}.`}
                actions={!creating && <button className={buttonClass.primary} onClick={() => setCreating(true)}><Plus className="w-4 h-4" /> Pedir página</button>}
            />

            {creating && <NewOrderForm data={data} onCancel={() => setCreating(false)} onDone={() => { setCreating(false); load() }} />}

            {openOrders.length > 0 && (
                <div className="space-y-2">
                    <h2 className="text-sm font-semibold text-slate-700 flex items-center gap-2"><Clock className="w-4 h-4" /> Pedidos em andamento</h2>
                    {openOrders.map(o => (
                        <div key={o.id} className={cn(cardClass, 'p-4 flex flex-col sm:flex-row sm:items-center gap-3 justify-between')}>
                            <div className="min-w-0">
                                <p className="font-medium text-slate-900">{o.kind === 'ajuste' ? 'Ajuste · ' : ''}{o.product_name}</p>
                                <p className="text-xs text-slate-500">{o.desired_slug ? `${PAGES_DOMAIN}/${o.desired_slug} · ` : ''}pedido em {new Date(o.created_at).toLocaleDateString('pt-BR')} · {brl(o.price_micros / 1_000_000)}</p>
                                {o.admin_note && <p className="text-xs text-slate-600 mt-1">Recado: {o.admin_note}</p>}
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                                <span className={cn('text-xs font-medium rounded-full px-2.5 py-1', STATUS_TONE[o.status])}>{STATUS_LABEL[o.status]}</span>
                                {o.status === 'aguardando_pagamento' && (
                                    <button className={buttonClass.primary} disabled={paying === o.id} onClick={() => payNow(o.id)}>{paying === o.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wallet className="w-4 h-4" />} Pagar agora</button>
                                )}
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {data.pages.length === 0 && openOrders.length === 0 && !creating && (
                <EmptyState icon={<FileText className="w-6 h-6" />} title="Peça sua primeira página de venda">
                    Conte sobre o produto, mande as fotos e a gente entrega a página pronta, ligada ao seu WhatsApp.
                </EmptyState>
            )}

            {data.pages.length > 0 && (
                <div className="space-y-2">
                    <h2 className="text-sm font-semibold text-slate-700">Suas páginas</h2>
                    {data.pages.map(p => (
                        <div key={p.id} className={cn(cardClass, 'p-4')}>
                            <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
                                <div className="min-w-0">
                                    <p className="font-medium text-slate-900">{p.title}</p>
                                    <a href={p.url} target="_blank" rel="noreferrer" className="text-sm text-emerald-700 hover:underline inline-flex items-center gap-1">{p.url.replace('https://', '')} <ExternalLink className="w-3 h-3" /></a>
                                    {p.status === 'fora_do_ar' && <p className="text-xs text-rose-600 mt-1">Fora do ar. Fale com o suporte.</p>}
                                </div>
                                <div className="flex items-center gap-4 text-center shrink-0">
                                    <div><p className="text-lg font-semibold tabular-nums">{p.visits.toLocaleString('pt-BR')}</p><p className="text-xs text-slate-500">Visitas</p></div>
                                    <div><p className="text-lg font-semibold tabular-nums">{(p.whatsapp_clicks + p.checkout_clicks).toLocaleString('pt-BR')}</p><p className="text-xs text-slate-500">Cliques em comprar</p></div>
                                </div>
                            </div>
                            <div className="flex gap-2 mt-3">
                                <button className={buttonClass.secondary} onClick={() => { navigator.clipboard.writeText(p.url); toast.success('Link copiado.') }}><Copy className="w-4 h-4" /> Copiar link</button>
                                {adjusting !== p.id && <button className={buttonClass.secondary} onClick={() => setAdjusting(p.id)}><Wrench className="w-4 h-4" /> Pedir ajuste</button>}
                            </div>
                            {adjusting === p.id && <AdjustForm page={p} price={data.prices.adjust} onCancel={() => setAdjusting(null)} onDone={() => { setAdjusting(null); load() }} />}
                        </div>
                    ))}
                </div>
            )}

            <p className="text-xs text-slate-400">
                Usamos só as informações e fotos que você mandar. Não fazemos página com promessa milagrosa, depoimento inventado ou marca de outra empresa.
                Se algo do pedido não puder entrar, avisamos antes de criar.
            </p>
        </PageShell>
    )
}
