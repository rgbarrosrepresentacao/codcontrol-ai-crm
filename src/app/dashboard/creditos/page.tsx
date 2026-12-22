'use client'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Sparkles, KeyRound, Wallet, Loader2, CheckCircle2, Lightbulb, History, Gift, ShieldCheck, MessageCircle } from 'lucide-react'
import { PageShell, PageHeader, cardClass, buttonClass } from '@/components/ui/page'
import { cn } from '@/lib/utils'

interface Overview {
    mode: 'own_key' | 'credits'
    creditsAvailable: boolean
    balanceMicros: number
    hasOwnKey: boolean
    trialBonusReais: number
    trialGranted: boolean
    estimate: { costPerConversationReais: number; fromOwnHistory: boolean; conversationsPerDay: number | null }
    last14: { spentMicros: number; conversations: number; days: number }
    packs: Array<{ reais: number; checkoutUrl: string; conversations: number; duration: string }>
    examples: Array<{ perDay: number; duration: string }>
    transactions: Array<{ kind: string; amount_micros: number; created_at: string; note: string | null }>
}

const brl = (reais: number) => reais.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const fromMicros = (m: number) => brl(m / 1_000_000)
const TX_LABEL: Record<string, string> = { recarga: 'Recarga', bonus_teste: 'Presente do teste grátis', estorno: 'Estorno', ajuste: 'Ajuste', pagina_venda: 'Página de venda', ajuste_pagina: 'Ajuste de página' }

export default function CreditosPage() {
    const [data, setData] = useState<Overview | null>(null)
    const [loading, setLoading] = useState(true)
    const [saving, setSaving] = useState(false)
    const [ownKey, setOwnKey] = useState('')

    const load = async () => {
        setLoading(true)
        try {
            const res = await fetch('/api/ai-credits', { cache: 'no-store' })
            const json = await res.json()
            if (!res.ok) throw new Error(json.error || 'Erro')
            setData(json)
        } catch (err) {
            toast.error(err instanceof Error ? err.message : 'Não consegui carregar seus créditos.')
        } finally {
            setLoading(false)
        }
    }
    useEffect(() => { load() }, [])

    const switchMode = async (mode: 'credits' | 'own_key') => {
        setSaving(true)
        try {
            const res = await fetch('/api/ai-credits', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(mode === 'own_key' && ownKey.trim() ? { mode, key: ownKey.trim() } : { mode }),
            })
            const json = await res.json()
            if (!res.ok) throw new Error(json.error || 'Erro')
            toast.success(mode === 'credits' ? 'Pronto! A IA agora usa os Créditos CodControl.' : 'Pronto! A IA agora usa a sua chave da OpenAI.')
            setOwnKey('')
            await load()
        } catch (err) {
            toast.error(err instanceof Error ? err.message : 'Não consegui salvar.')
        } finally {
            setSaving(false)
        }
    }

    if (loading && !data) {
        return <PageShell><div className="flex items-center gap-2 text-slate-500"><Loader2 className="w-4 h-4 animate-spin" /> Carregando seus créditos…</div></PageShell>
    }
    if (!data) return <PageShell><p className="text-slate-500">Não consegui carregar seus créditos. Atualize a página.</p></PageShell>

    const credits = data.mode === 'credits'
    const est = data.estimate
    const balanceReais = data.balanceMicros / 1_000_000
    const convLeft = Math.floor(balanceReais / est.costPerConversationReais)

    return (
        <PageShell>
            <PageHeader
                title="Créditos de IA"
                description="A Camila usa inteligência artificial para conversar com suas clientes. Escolha como pagar por isso: do jeito fácil, recarregando aqui, ou com a sua própria chave da OpenAI."
            />

            {/* As 2 opções */}
            <div className="grid gap-4 md:grid-cols-2">
                <div className={cn(cardClass, 'p-5 relative', credits && 'ring-2 ring-emerald-500 border-emerald-200')}>
                    {credits && <span className="absolute top-4 right-4 inline-flex items-center gap-1 text-xs font-semibold text-emerald-700"><CheckCircle2 className="w-4 h-4" /> Em uso</span>}
                    <div className="flex items-center gap-2"><Sparkles className="w-5 h-5 text-emerald-600" /><h2 className="font-semibold text-slate-900">Créditos CodControl</h2></div>
                    <p className="text-xs font-semibold text-emerald-700 mt-1">Mais fácil · recomendado</p>
                    <p className="text-sm text-slate-600 mt-3">Não precisa configurar nada nem criar conta em outro lugar. Você recarrega aqui dentro e a Camila já sai atendendo.</p>
                    {!credits && (
                        data.creditsAvailable
                            ? <button className={cn(buttonClass.primary, 'mt-4')} disabled={saving} onClick={() => switchMode('credits')}>{saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />} Usar Créditos CodControl</button>
                            : <p className="mt-4 text-xs text-slate-500 bg-slate-50 rounded-lg px-3 py-2">Disponível em breve.</p>
                    )}
                </div>

                <div className={cn(cardClass, 'p-5 relative', !credits && 'ring-2 ring-emerald-500 border-emerald-200')}>
                    {!credits && data.hasOwnKey && <span className="absolute top-4 right-4 inline-flex items-center gap-1 text-xs font-semibold text-emerald-700"><CheckCircle2 className="w-4 h-4" /> Em uso</span>}
                    <div className="flex items-center gap-2"><KeyRound className="w-5 h-5 text-slate-600" /><h2 className="font-semibold text-slate-900">Minha chave da OpenAI</h2></div>
                    <p className="text-xs font-semibold text-slate-500 mt-1">Para quem já tem conta na OpenAI</p>
                    <p className="text-sm text-slate-600 mt-3">Você cola a sua chave (começa com “sk-”) e paga a OpenAI direto, recarregando lá no site deles.</p>
                    <div className="mt-4 flex flex-col sm:flex-row gap-2">
                        <input
                            type="password" value={ownKey} onChange={e => setOwnKey(e.target.value)}
                            placeholder={data.hasOwnKey ? 'Chave salva — cole outra para trocar' : 'sk-...'}
                            className="flex-1 h-9 rounded-lg border border-slate-200 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                            autoComplete="off"
                        />
                        <button className={buttonClass.secondary} disabled={saving || (!ownKey.trim() && (!data.hasOwnKey || !credits))} onClick={() => switchMode('own_key')}>
                            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />} {credits ? 'Usar minha chave' : 'Salvar chave'}
                        </button>
                    </div>
                </div>
            </div>

            {/* Saldo */}
            {credits && (
                <div className={cn(cardClass, 'p-6 grid gap-6 md:grid-cols-[1fr_1.2fr]')}>
                    <div>
                        <p className="text-sm font-medium text-slate-500 flex items-center gap-2"><Wallet className="w-4 h-4" /> Seu saldo</p>
                        <p className={cn('text-4xl font-semibold tracking-tight mt-1 tabular-nums', balanceReais <= 0 ? 'text-rose-600' : balanceReais < 5 ? 'text-amber-600' : 'text-slate-900')}>{fromMicros(data.balanceMicros)}</p>
                        <p className="text-sm text-slate-500 mt-1">{balanceReais > 0 ? `Dá para umas ${convLeft.toLocaleString('pt-BR')} conversas.` : 'Sem saldo: recarregue para a Camila voltar a atender conversas novas.'}</p>
                        {data.trialGranted && <p className="mt-3 inline-flex items-center gap-1.5 text-xs text-emerald-700 bg-emerald-50 rounded-full px-2.5 py-1"><Gift className="w-3.5 h-3.5" /> Você ganhou {brl(data.trialBonusReais)} de presente no teste grátis</p>}
                    </div>
                    <div className="rounded-xl bg-emerald-50/70 border border-emerald-100 p-4">
                        <p className="font-semibold text-emerald-900 flex items-center gap-2"><Lightbulb className="w-4 h-4" /> Os créditos duram bastante</p>
                        <p className="text-sm text-emerald-900/80 mt-2">
                            Uma conversa inteira da Camila custa {est.fromOwnHistory ? <>em média <strong>{brl(est.costPerConversationReais)}</strong> (conta feita com as suas conversas)</> : <>cerca de <strong>{brl(est.costPerConversationReais)}</strong> (estimativa)</>}.
                            {' '}Com {brl(data.packs[0]?.reais ?? 30)} você atende umas <strong>{(data.packs[0]?.conversations ?? 300).toLocaleString('pt-BR')} conversas</strong>.
                        </p>
                        <ul className="mt-3 space-y-1 text-sm text-emerald-900/80">
                            {data.examples.map(ex => <li key={ex.perDay}>• Loja com <strong>{ex.perDay} conversas por dia</strong>: {brl(data.packs[0]?.reais ?? 30)} dura {ex.duration}</li>)}
                        </ul>
                        {est.conversationsPerDay ? <p className="text-xs text-emerald-900/70 mt-3">Nos últimos 14 dias você teve {est.conversationsPerDay < 1 ? 'menos de 1 conversa por dia' : `umas ${Math.round(est.conversationsPerDay)} conversas por dia`}.</p> : null}
                    </div>
                </div>
            )}

            {/* Pacotes */}
            {credits && (
                <div>
                    <h2 className="font-semibold text-slate-900 mb-3">Recarregar</h2>
                    <div className="grid gap-4 sm:grid-cols-3">
                        {data.packs.map((p, i) => (
                            <div key={p.reais} className={cn(cardClass, 'p-5 flex flex-col', i === 1 && 'ring-2 ring-emerald-500 border-emerald-200')}>
                                <p className="text-3xl font-semibold text-slate-900">{brl(p.reais)}</p>
                                <p className="text-sm text-slate-600 mt-1 flex items-center gap-1.5"><MessageCircle className="w-4 h-4 text-emerald-600" /> umas {p.conversations.toLocaleString('pt-BR')} conversas</p>
                                {p.duration && <p className="text-xs text-slate-500 mt-1">No seu ritmo, dura {p.duration}.</p>}
                                <div className="mt-4 flex-1 flex items-end">
                                    {p.checkoutUrl
                                        ? <a href={p.checkoutUrl} target="_blank" rel="noopener noreferrer" className={cn(buttonClass.primary, 'w-full')}>Recarregar {brl(p.reais)}</a>
                                        : <span className="w-full text-center text-xs text-slate-500 bg-slate-50 rounded-lg px-3 py-2">Recarga disponível em breve</span>}
                                </div>
                            </div>
                        ))}
                    </div>
                    <p className="text-xs text-slate-500 mt-3 flex items-start gap-1.5"><ShieldCheck className="w-4 h-4 shrink-0 text-emerald-600" /> Pague com o mesmo e-mail da sua conta: o saldo entra sozinho em poucos minutos. Se o crédito acabar, a Camila termina as conversas que estão em andamento e as novas ficam no Chat ao Vivo para você.</p>
                </div>
            )}

            {/* Histórico */}
            {credits && (
                <div className={cn(cardClass, 'p-5')}>
                    <h2 className="font-semibold text-slate-900 flex items-center gap-2"><History className="w-4 h-4" /> Últimos movimentos</h2>
                    <p className="text-sm text-slate-500 mt-1">Nos últimos 14 dias a IA atendeu {data.last14.conversations} conversas e usou {fromMicros(data.last14.spentMicros)}.</p>
                    {data.transactions.length === 0
                        ? <p className="text-sm text-slate-500 mt-4">Nenhuma recarga ainda.</p>
                        : (
                            <ul className="mt-4 divide-y divide-slate-100">
                                {data.transactions.map((t, i) => (
                                    <li key={i} className="py-2.5 flex items-center justify-between text-sm">
                                        <span className="text-slate-700">{TX_LABEL[t.kind] || t.kind}<span className="text-slate-400 ml-2">{new Date(t.created_at).toLocaleDateString('pt-BR')}</span></span>
                                        <span className={cn('font-semibold tabular-nums', t.amount_micros >= 0 ? 'text-emerald-700' : 'text-rose-600')}>{t.amount_micros >= 0 ? '+' : ''}{fromMicros(t.amount_micros)}</span>
                                    </li>
                                ))}
                            </ul>
                        )}
                </div>
            )}
        </PageShell>
    )
}
