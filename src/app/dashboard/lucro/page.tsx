'use client'
import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { TrendingUp, RefreshCw, Loader2, Settings2, AlertTriangle, Info, Megaphone } from 'lucide-react'
import { PageShell, PageHeader, StatCard, cardClass, buttonClass, EmptyState } from '@/components/ui/page'
import { cn } from '@/lib/utils'

type Period = 'hoje' | '7d' | '30d'

interface AdRow {
    ad_id: string; name: string; campaign: string | null
    spend: number; conversations: number; orders: number; delivered: number; frustrated: number; pending: number
    revenue: number; productCost: number; shippingCost: number; received?: number; realValue?: number; profit: number; forecastProfit: number
    costPerConversation: number | null; costPerOrder: number | null; roas: number | null
}
interface Report {
    ads: AdRow[]
    totals: Omit<AdRow, 'ad_id' | 'name' | 'campaign'>
    deliveryRate: number
    deliveryRateFromHistory: boolean
    missingCostProducts: number
    period: { from: string; to: string; label: string }
    settings: { ad_account_ids: string[]; last_sync_at: string | null; last_sync_error: string | null; send_purchase: boolean }
}
interface SettingsData {
    settings: { ad_account_ids: string[]; cost_per_delivered: number; cost_per_frustrated: number; dataset_id: string | null; send_purchase: boolean; purchase_moment: 'pedido' | 'entrega'; last_sync_at: string | null; last_sync_error: string | null }
    token: { source: 'proprio' | 'whatsapp'; hasWaba: boolean; permissions: { name: string; why: string; ok: boolean }[] | null } | null
    accounts: { id: string; name: string; currency: string | null; status: number | null }[]
    accountsError: string | null
}

const PERIODS: { value: Period; label: string }[] = [
    { value: 'hoje', label: 'Hoje' },
    { value: '7d', label: '7 dias' },
    { value: '30d', label: '30 dias' },
]

const brl = (v: number | null | undefined) =>
    v === null || v === undefined ? '—' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const when = (iso: string | null) =>
    iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'nunca'
const profitTone = (v: number) => (v > 0 ? 'text-emerald-700' : v < 0 ? 'text-rose-600' : 'text-slate-500')
const toNumber = (s: string) => Number(String(s).replace(/\./g, '').replace(',', '.')) || 0
const moneyText = (v: number) => (v ? String(v).replace('.', ',') : '')

export default function LucroPorAnuncioPage() {
    const [period, setPeriod] = useState<Period>('7d')
    const [report, setReport] = useState<Report | null>(null)
    const [loading, setLoading] = useState(true)
    const [syncing, setSyncing] = useState(false)
    const [showSettings, setShowSettings] = useState(false)

    const load = useCallback(async (p: Period) => {
        setLoading(true)
        try {
            const res = await fetch(`/api/ads/profit?period=${p}`)
            const data = await res.json()
            if (!res.ok) throw new Error(data.error)
            setReport(data)
            if (!data.settings.ad_account_ids.length) setShowSettings(true)
        } catch (err) {
            toast.error(err instanceof Error && err.message ? err.message : 'Não foi possível carregar o relatório.')
        } finally {
            setLoading(false)
        }
    }, [])

    useEffect(() => { load(period) }, [period, load])

    const syncNow = async () => {
        setSyncing(true)
        try {
            const res = await fetch('/api/ads/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ days: period === '30d' ? 30 : 7 }) })
            const data = await res.json()
            if (!res.ok) toast.error(data.error || 'Não foi possível atualizar o gasto.')
            else toast.success('Gasto dos anúncios atualizado.')
            await load(period)
        } finally {
            setSyncing(false)
        }
    }

    const t = report?.totals
    const configured = !!report?.settings.ad_account_ids.length

    return (
        <PageShell>
            <PageHeader
                title="Lucro por anúncio"
                description="Quanto cada anúncio gastou, quantas clientes trouxe, quantas compraram e quanto sobrou no bolso."
                actions={<>
                    <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                        {PERIODS.map(p => (
                            <button key={p.value} onClick={() => setPeriod(p.value)}
                                className={cn('h-8 px-3 rounded-md text-sm font-medium transition-colors', period === p.value ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-slate-50')}>
                                {p.label}
                            </button>
                        ))}
                    </div>
                    {configured && (
                        <button onClick={syncNow} disabled={syncing} className={buttonClass.secondary}>
                            {syncing ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                            Atualizar gasto
                        </button>
                    )}
                    <button onClick={() => setShowSettings(s => !s)} className={buttonClass.secondary}>
                        <Settings2 className="w-4 h-4" /> Configurar
                    </button>
                </>}
            />

            {showSettings && <SettingsCard onSaved={() => load(period)} />}

            {loading && !report ? (
                <div className="flex justify-center py-20"><Loader2 className="w-6 h-6 animate-spin text-slate-400" /></div>
            ) : report && t ? (
                <>
                    {report.settings.last_sync_error && (
                        <div className="flex gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
                            <AlertTriangle className="w-5 h-5 shrink-0" />
                            <div><b>Não consegui puxar o gasto da Meta.</b> {report.settings.last_sync_error}</div>
                        </div>
                    )}

                    <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
                        <StatCard label="Gasto em anúncios" value={brl(t.spend)} hint={configured ? `atualizado ${when(report.settings.last_sync_at)}` : 'escolha a conta de anúncio'} />
                        <StatCard label="Faturamento entregue" value={brl(t.revenue)} hint={`${t.delivered} entregue(s)`} />
                        <StatCard label="Você recebe" value={brl(t.received ?? 0)} hint={t.delivered ? `${t.realValue ?? 0} de ${t.delivered} com o valor real da Logzz` : 'dos pedidos entregues'} />
                        <StatCard label="Lucro até agora" value={brl(t.profit)} tone={t.profit > 0 ? 'emerald' : t.profit < 0 ? 'rose' : 'slate'} hint="só pedidos já entregues" />
                        <StatCard label="Lucro previsto" value={brl(t.forecastProfit)} tone={t.forecastProfit > 0 ? 'emerald' : t.forecastProfit < 0 ? 'rose' : 'slate'} hint={`se ${Math.round(report.deliveryRate * 100)}% dos ${t.pending} a caminho forem entregues`} />
                        <StatCard label="Pedidos" value={t.orders} hint={`${t.conversations} conversa(s) · ${t.frustrated} frustrado(s)`} />
                    </div>

                    {report.ads.length === 0 ? (
                        <EmptyState icon={<Megaphone className="w-5 h-5" />} title={`Nada no período (${report.period.label})`}>
                            Quando os anúncios gastarem e as clientes chegarem pelo WhatsApp, cada anúncio aparece aqui.
                        </EmptyState>
                    ) : (
                        <div className={cn(cardClass, 'overflow-x-auto')}>
                            <table className="w-full text-sm">
                                <thead>
                                    <tr className="text-left text-[12px] text-slate-500 border-b border-slate-100">
                                        <th className="px-4 py-3 font-medium">Anúncio</th>
                                        <th className="px-3 py-3 font-medium text-right">Gasto</th>
                                        <th className="px-3 py-3 font-medium text-right">Conversas</th>
                                        <th className="px-3 py-3 font-medium text-right">Custo por conversa</th>
                                        <th className="px-3 py-3 font-medium text-right">Pedidos</th>
                                        <th className="px-3 py-3 font-medium text-right">Custo por pedido</th>
                                        <th className="px-3 py-3 font-medium text-right">Entregue / Frustrado / A caminho</th>
                                        <th className="px-3 py-3 font-medium text-right">Faturamento</th>
                                        <th className="px-3 py-3 font-medium text-right">Você recebe</th>
                                        <th className="px-3 py-3 font-medium text-right">Lucro</th>
                                        <th className="px-4 py-3 font-medium text-right">Previsto</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {report.ads.map(ad => (
                                        <tr key={ad.ad_id} className="border-b border-slate-50 last:border-0 hover:bg-slate-50/50">
                                            <td className="px-4 py-3 max-w-[280px]">
                                                <p className="font-medium text-slate-900 truncate" title={ad.name}>{ad.name}</p>
                                                {ad.campaign && <p className="text-xs text-slate-400 truncate">{ad.campaign}</p>}
                                            </td>
                                            <td className="px-3 py-3 text-right tabular-nums">{ad.spend ? brl(ad.spend) : '—'}</td>
                                            <td className="px-3 py-3 text-right tabular-nums">{ad.conversations}</td>
                                            <td className="px-3 py-3 text-right tabular-nums">{brl(ad.costPerConversation)}</td>
                                            <td className="px-3 py-3 text-right tabular-nums">{ad.orders}</td>
                                            <td className="px-3 py-3 text-right tabular-nums">{brl(ad.costPerOrder)}</td>
                                            <td className="px-3 py-3 text-right tabular-nums text-slate-600">{ad.delivered} / {ad.frustrated} / {ad.pending}</td>
                                            <td className="px-3 py-3 text-right tabular-nums">{brl(ad.revenue)}</td>
                                            <td className="px-3 py-3 text-right tabular-nums">{brl(ad.received ?? 0)}</td>
                                            <td className={cn('px-3 py-3 text-right tabular-nums font-semibold', profitTone(ad.profit))}>{brl(ad.profit)}</td>
                                            <td className={cn('px-4 py-3 text-right tabular-nums', profitTone(ad.forecastProfit))}>{brl(ad.forecastProfit)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}

                    <div className="space-y-2 text-xs text-slate-500">
                        {report.missingCostProducts > 0 && (
                            <p className="flex gap-2 text-amber-700"><AlertTriangle className="w-4 h-4 shrink-0" />
                                {report.missingCostProducts} produto(s) vendido(s) sem custo na ficha. Preencha o custo em Produtos para o lucro ficar certo.</p>
                        )}
                        <p className="flex gap-2"><Info className="w-4 h-4 shrink-0" />
                            Lucro = o que você recebe dos entregues − custo dos frustrados − gasto do anúncio. &quot;Você recebe&quot; usa a comissão que a Logzz informa em cada pedido
                            (o mesmo valor da coluna Comissão na Logzz); sem ela, usa faturamento − custo do produto − frete e taxas abaixo. O previsto usa a taxa de entrega
                            {report.deliveryRateFromHistory ? ' da sua conta nos últimos 90 dias' : ' de 70% (ainda não há histórico suficiente)'}.
                            A cliente conta para o anúncio que a trouxe, mesmo que compre dias depois.</p>
                    </div>
                </>
            ) : null}
        </PageShell>
    )
}

interface PurchaseCheck { ready: boolean; steps: { label: string; ok: boolean; detail?: string }[]; linkedDatasets: string[] }

/** "Testar aviso": confere se a Meta vai aceitar o aviso de venda, sem mandar venda nenhuma. */
function PurchaseCheckBox({ onChanged }: { onChanged: () => void }) {
    const [check, setCheck] = useState<PurchaseCheck | null>(null)
    const [busy, setBusy] = useState(false)

    const test = async () => {
        setBusy(true)
        try {
            const res = await fetch('/api/ads/purchase-check')
            const d = await res.json()
            if (!res.ok) throw new Error(d.error)
            setCheck(d)
        } catch (err) {
            toast.error(err instanceof Error && err.message ? err.message : 'Não foi possível testar.')
        } finally {
            setBusy(false)
        }
    }

    const link = async () => {
        setBusy(true)
        try {
            const res = await fetch('/api/ads/purchase-check', { method: 'POST' })
            const d = await res.json()
            if (!res.ok) throw new Error(d.error)
            toast.success(`Pronto: o aviso agora usa o conjunto de dados do WhatsApp (${d.datasetId}).`)
            setCheck(d.check)
            onChanged()
        } catch (err) {
            toast.error(err instanceof Error && err.message ? err.message : 'Não foi possível ligar.')
        } finally {
            setBusy(false)
        }
    }

    const datasetStep = check?.steps.find(s => s.label === 'Conjunto de dados ligado ao WhatsApp')
    return (
        <div className="mt-3">
            <button onClick={test} disabled={busy} className={buttonClass.secondary}>
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                Testar aviso
            </button>
            <span className="ml-2 text-xs text-slate-400">Só confere; não manda venda nenhuma para a Meta.</span>
            {check && (
                <div className={cn('mt-3 rounded-lg border p-3 text-sm max-w-xl', check.ready ? 'border-emerald-200 bg-emerald-50' : 'border-amber-200 bg-amber-50')}>
                    <p className={cn('font-medium', check.ready ? 'text-emerald-800' : 'text-amber-800')}>
                        {check.ready ? 'Tudo certo: a Meta vai receber as vendas.' : 'Falta acertar:'}
                    </p>
                    <ul className="mt-1 space-y-1">
                        {check.steps.map(s => (
                            <li key={s.label} className={s.ok ? 'text-emerald-700' : 'text-rose-600'}>
                                {s.ok ? '✓' : '✗'} {s.label}{s.detail ? ` — ${s.detail}` : ''}
                            </li>
                        ))}
                    </ul>
                    {datasetStep && !datasetStep.ok && (
                        <button onClick={link} disabled={busy} className={cn(buttonClass.primary, 'mt-3')}>
                            {check.linkedDatasets.length ? 'Usar o do WhatsApp' : 'Ligar agora'}
                        </button>
                    )}
                </div>
            )}
        </div>
    )
}

function SettingsCard({ onSaved }: { onSaved: () => void }) {
    const [data, setData] = useState<SettingsData | null>(null)
    const [accounts, setAccounts] = useState<string[]>([])
    const [manualAccount, setManualAccount] = useState('')
    const [delivered, setDelivered] = useState('')
    const [frustrated, setFrustrated] = useState('')
    const [datasetId, setDatasetId] = useState('')
    const [sendPurchase, setSendPurchase] = useState(false)
    const [purchaseMoment, setPurchaseMoment] = useState<'pedido' | 'entrega'>('entrega')
    const [token, setToken] = useState('')
    const [saving, setSaving] = useState(false)

    const load = useCallback(async () => {
        const res = await fetch('/api/ads/settings')
        const d: SettingsData = await res.json()
        if (!res.ok) return
        setData(d)
        setAccounts(d.settings.ad_account_ids)
        setDelivered(moneyText(d.settings.cost_per_delivered))
        setFrustrated(moneyText(d.settings.cost_per_frustrated))
        setDatasetId(d.settings.dataset_id || '')
        setSendPurchase(d.settings.send_purchase)
        setPurchaseMoment(d.settings.purchase_moment === 'pedido' ? 'pedido' : 'entrega')
    }, [])
    useEffect(() => { load() }, [load])

    const save = async () => {
        setSaving(true)
        try {
            const ids = [...accounts, ...manualAccount.split(/[\s,;]+/).filter(Boolean)]
            const body: Record<string, unknown> = {
                ad_account_ids: ids,
                cost_per_delivered: toNumber(delivered),
                cost_per_frustrated: toNumber(frustrated),
                dataset_id: datasetId.trim(),
                send_purchase: sendPurchase,
                purchase_moment: purchaseMoment,
            }
            if (token.trim()) body.token = token.trim()
            const res = await fetch('/api/ads/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
            const d = await res.json()
            if (!res.ok) throw new Error(d.error)
            if (d.sync && !d.sync.ok) toast.warning(`Salvo, mas o gasto não veio: ${d.sync.error}`)
            else toast.success('Configuração salva.')
            setToken('')
            setManualAccount('')
            await load()
            onSaved()
        } catch (err) {
            toast.error(err instanceof Error && err.message ? err.message : 'Não foi possível salvar.')
        } finally {
            setSaving(false)
        }
    }

    const clearOwnToken = async () => {
        const res = await fetch('/api/ads/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: '' }) })
        if (res.ok) { toast.success('Voltou a usar a chave da API Oficial.'); await load() }
    }

    if (!data) return <div className={cn(cardClass, 'p-5 flex justify-center')}><Loader2 className="w-5 h-5 animate-spin text-slate-400" /></div>

    const inputClass = 'w-full h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/40'
    const known = new Set(data.accounts.map(a => a.id))

    return (
        <div className={cn(cardClass, 'p-5 space-y-6')}>
            <div>
                <h2 className="font-semibold text-slate-900">1. Conta de anúncio</h2>
                <p className="text-sm text-slate-500 mt-0.5">De onde o CRM puxa o gasto de cada anúncio, de hora em hora.</p>
                {data.accounts.length > 0 ? (
                    <div className="mt-3 grid sm:grid-cols-2 gap-2">
                        {data.accounts.map(a => (
                            <label key={a.id} className={cn('flex items-center gap-3 rounded-lg border p-3 cursor-pointer', accounts.includes(a.id) ? 'border-emerald-300 bg-emerald-50/50' : 'border-slate-200')}>
                                <input type="checkbox" checked={accounts.includes(a.id)}
                                    onChange={e => setAccounts(s => e.target.checked ? [...s, a.id] : s.filter(x => x !== a.id))} />
                                <span className="min-w-0">
                                    <span className="block text-sm font-medium text-slate-900 truncate">{a.name}</span>
                                    <span className="block text-xs text-slate-400">{a.id}{a.status !== null && a.status !== 1 ? ' · conta não está ativa' : ''}</span>
                                </span>
                            </label>
                        ))}
                    </div>
                ) : (
                    <div className="mt-3 space-y-2">
                        {data.accountsError && <p className="text-sm text-amber-700 flex gap-2"><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />{data.accountsError}</p>}
                        {!data.token && <p className="text-sm text-amber-700">Ainda não há chave da Meta. Conecte a API Oficial do WhatsApp ou cole uma chave no item 4.</p>}
                    </div>
                )}
                {accounts.filter(a => !known.has(a)).length > 0 && (
                    <p className="text-xs text-slate-500 mt-2">Também escolhidas: {accounts.filter(a => !known.has(a)).join(', ')}
                        <button className="ml-2 underline" onClick={() => setAccounts(s => s.filter(x => known.has(x)))}>tirar</button></p>
                )}
                <input className={cn(inputClass, 'mt-2 max-w-sm')} placeholder="Ou digite o número da conta de anúncio"
                    value={manualAccount} onChange={e => setManualAccount(e.target.value)} />
            </div>

            <div>
                <h2 className="font-semibold text-slate-900">2. Custos da entrega</h2>
                <p className="text-sm text-slate-500 mt-0.5">
                    Com a Logzz ligada (&quot;atualizar sozinho&quot;), cada pedido já vem com o valor real que você recebe e o frete de entregue abaixo não é usado.
                    O custo do produto vem da ficha em Produtos (se você é afiliado, deixe o custo em branco). O custo por frustrado continua valendo.
                </p>
                <div className="mt-3 grid sm:grid-cols-2 gap-3 max-w-xl">
                    <label className="text-sm text-slate-700">Frete + taxas por pedido <b>entregue</b> (R$)
                        <input className={cn(inputClass, 'mt-1')} inputMode="decimal" placeholder="ex.: 25,00" value={delivered} onChange={e => setDelivered(e.target.value)} />
                    </label>
                    <label className="text-sm text-slate-700">Custo por pedido <b>frustrado</b> (R$)
                        <input className={cn(inputClass, 'mt-1')} inputMode="decimal" placeholder="ex.: 15,00" value={frustrated} onChange={e => setFrustrated(e.target.value)} />
                    </label>
                </div>
            </div>

            <div>
                <h2 className="font-semibold text-slate-900">3. Avisar a Meta das vendas (Pixel)</h2>
                <p className="text-sm text-slate-500 mt-0.5">
                    Quando sai uma venda de cliente que veio de anúncio, o CRM avisa a Meta. Assim o Facebook aprende quem compra e procura mais gente parecida.
                </p>
                <div className="mt-3 flex flex-col sm:flex-row gap-3 sm:items-end max-w-xl">
                    <label className="text-sm text-slate-700 flex-1">Número do conjunto de dados (Pixel)
                        <input className={cn(inputClass, 'mt-1')} inputMode="numeric" placeholder="número do conjunto de dados" value={datasetId} onChange={e => setDatasetId(e.target.value)} />
                    </label>
                    <label className="flex items-center gap-2 text-sm text-slate-700 h-9">
                        <input type="checkbox" checked={sendPurchase} onChange={e => setSendPurchase(e.target.checked)} />
                        Avisar as vendas
                    </label>
                </div>
                {data.token && !data.token.hasWaba && (
                    <p className="text-xs text-amber-700 mt-2">O aviso só funciona com a API Oficial do WhatsApp conectada.</p>
                )}
                <fieldset className="mt-3 max-w-xl">
                    <legend className="text-sm font-medium text-slate-700">Quando avisar a venda (pedido com pagamento na entrega)</legend>
                    <label className="flex items-start gap-2 text-sm text-slate-700 mt-1.5">
                        <input type="radio" name="purchase-moment" className="mt-0.5" checked={purchaseMoment === 'entrega'} onChange={() => setPurchaseMoment('entrega')} />
                        <span><b>Quando o pedido for entregue</b> (recomendado)
                            <span className="block text-slate-500">A Meta só fica sabendo de quem recebeu e pagou. Ela aprende a procurar gente que não frustra.</span>
                        </span>
                    </label>
                    <label className="flex items-start gap-2 text-sm text-slate-700 mt-1.5">
                        <input type="radio" name="purchase-moment" className="mt-0.5" checked={purchaseMoment === 'pedido'} onChange={() => setPurchaseMoment('pedido')} />
                        <span><b>Quando o pedido for feito</b>
                            <span className="block text-slate-500">A Meta aprende mais rápido, mas conta também quem frustra ou recusa.</span>
                        </span>
                    </label>
                    <p className="text-xs text-slate-500 mt-1.5">
                        O pedido vira entregue pelo aviso da Logzz ou quando você muda a situação em Pedidos. Venda paga por link (Kiwify, Hotmart...) avisa sempre na hora do pagamento.
                    </p>
                </fieldset>
                <PurchaseCheckBox onChanged={load} />
            </div>

            <div>
                <h2 className="font-semibold text-slate-900">4. Chave da Meta <span className="text-slate-400 font-normal">(só se precisar)</span></h2>
                <p className="text-sm text-slate-500 mt-0.5">
                    {data.token?.source === 'proprio'
                        ? 'Usando a chave que você colou aqui.'
                        : data.token
                            ? 'Usando a mesma chave da API Oficial do WhatsApp. Se a conta de anúncio não aparecer, cole aqui uma chave com as permissões "ads_read" e "whatsapp_business_manage_events".'
                            : 'Cole uma chave de acesso da Meta com as permissões "ads_read" e "whatsapp_business_manage_events".'}
                </p>
                {data.token?.permissions && (
                    <ul className="mt-2 space-y-1 text-sm">
                        {data.token.permissions.map(p => (
                            <li key={p.name} className={p.ok ? 'text-emerald-700' : 'text-rose-600'}>
                                {p.ok ? '✓' : '✗'} <b>{p.name}</b> — {p.why}{p.ok ? '' : ' (falta nesta chave)'}
                            </li>
                        ))}
                        {data.token.permissions.every(p => p.ok) && data.accounts.length === 0 && (
                            <li className="text-amber-700">As permissões estão certas, mas a chave não enxerga nenhuma conta de anúncio. No Gerenciador de Negócios, em Usuários do sistema, atribua a conta de anúncio a este usuário e gere a chave de novo.</li>
                        )}
                    </ul>
                )}
                <div className="mt-3 flex gap-2 max-w-xl">
                    <input type="password" autoComplete="off" className={inputClass} placeholder="Colar nova chave (fica guardada com segurança)" value={token} onChange={e => setToken(e.target.value)} />
                    {data.token?.source === 'proprio' && <button onClick={clearOwnToken} className={buttonClass.secondary}>Usar a da API Oficial</button>}
                </div>
            </div>

            <div className="flex justify-end">
                <button onClick={save} disabled={saving} className={buttonClass.primary}>
                    {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <TrendingUp className="w-4 h-4" />}
                    Salvar
                </button>
            </div>
        </div>
    )
}
