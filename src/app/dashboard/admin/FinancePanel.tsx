'use client'
import { useEffect, useState } from 'react'
import { AlertCircle, DollarSign, History, Loader2, RefreshCcw, ShoppingBag, TrendingUp, Wallet, type LucideIcon } from 'lucide-react'
import { toast } from 'sonner'
import { formatCurrency, formatDate } from '@/lib/utils'
import { getKiwifyStatsAction, refundKiwifyOrderAction } from './actions'

type Stats = Awaited<ReturnType<typeof getKiwifyStatsAction>>

const STATUS: Record<string, string> = {
    paid: 'Paga',
    approved: 'Paga',
    refunded: 'Reembolsada',
    refund_requested: 'Pediu reembolso',
    pending_refund: 'Reembolso a caminho',
    chargedback: 'Contestada',
    waiting_payment: 'Aguardando pagamento',
    pending: 'Pendente',
    processing: 'Processando',
    authorized: 'Autorizada',
    refused: 'Recusada',
}

const money = (cents: number | null | undefined) => (cents == null ? '—' : formatCurrency(cents / 100))

function Card({ icon: Icon, label, value, note, tone }: { icon: LucideIcon; label: string; value: React.ReactNode; note: string; tone: string }) {
    return (
        <div className="gradient-card border border-border rounded-xl p-6">
            <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-xl bg-secondary/60 flex items-center justify-center flex-shrink-0">
                    <Icon className={`w-6 h-6 ${tone}`} />
                </div>
                <div>
                    <h3 className="text-sm text-muted-foreground">{label}</h3>
                    <div className={`text-3xl font-bold ${tone}`}>{value}</div>
                    <div className="text-[11px] text-muted-foreground">{note}</div>
                </div>
            </div>
        </div>
    )
}

export default function FinancePanel() {
    const [stats, setStats] = useState<Stats | null>(null)
    const [loading, setLoading] = useState(true)
    const [refunding, setRefunding] = useState<string | null>(null)
    const [attempt, setAttempt] = useState(0)

    useEffect(() => {
        let alive = true
        getKiwifyStatsAction()
            .then(data => { if (alive) setStats(data) })
            .catch(() => { if (alive) setStats({ state: 'error' }) })
            .finally(() => { if (alive) setLoading(false) })
        return () => { alive = false }
    }, [attempt])

    const reload = () => { setLoading(true); setAttempt(n => n + 1) }

    const refund = async (orderId: string) => {
        if (!confirm('💸 DESEJA REALMENTE REEMBOLSAR ESTA VENDA? \n\nO dinheiro será devolvido ao cliente na Kiwify e o acesso dele será revogado automaticamente.')) return
        setRefunding(orderId)
        try {
            await refundKiwifyOrderAction(orderId)
            toast.success('Reembolso solicitado com sucesso na Kiwify!')
            reload()
        } catch {
            toast.error('A Kiwify não fez o reembolso. Confira a venda no painel da Kiwify.')
        } finally {
            setRefunding(null)
        }
    }

    if (loading) {
        return <div className="py-20 flex justify-center"><Loader2 className="w-10 h-10 animate-spin text-primary" /></div>
    }

    if (!stats || stats.state !== 'ok') {
        const missing = stats?.state === 'missing'
        return (
            <div className="gradient-card border border-border rounded-xl p-6 space-y-3">
                <div className="flex items-center gap-2 font-semibold text-foreground">
                    <AlertCircle className="w-5 h-5 text-orange-400" />
                    {missing ? 'Falta ligar a Kiwify ao sistema' : 'Não consegui falar com a Kiwify'}
                </div>
                {missing ? (
                    <ol className="list-decimal pl-5 text-sm text-muted-foreground space-y-1">
                        <li>Na Kiwify, abra Apps → API → Criar API Key.</li>
                        <li>Copie o client_id, o client_secret e o account_id.</li>
                        <li>No painel do servidor (Coolify), no app do CodControl, em Environment Variables, crie KIWIFY_CLIENT_ID, KIWIFY_CLIENT_SECRET e KIWIFY_ACCOUNT_ID.</li>
                        <li>Publique o app de novo.</li>
                    </ol>
                ) : (
                    <p className="text-sm text-muted-foreground">Confira se as três chaves estão certas e tente de novo.</p>
                )}
                <button onClick={reload} className="text-sm font-bold text-primary flex items-center gap-2">
                    <RefreshCcw className="w-4 h-4" /> Tentar de novo
                </button>
            </div>
        )
    }

    const { balance, month, sales, partial } = stats

    return (
        <div className="space-y-6 animate-slide-up">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Card icon={ShoppingBag} tone="text-emerald-400" label="Vendido neste mês" value={money(month.grossCents)}
                    note={`${month.count} ${month.count === 1 ? 'venda paga' : 'vendas pagas'}`} />
                <Card icon={TrendingUp} tone="text-emerald-400" label="Sua parte neste mês" value={money(month.netCents)} note="Valor líquido informado pela Kiwify" />
                <Card icon={Wallet} tone="text-emerald-400" label="Saldo disponível" value={money(balance?.available)} note="Pronto para saque" />
                <Card icon={DollarSign} tone="text-orange-400" label="Saldo pendente" value={money(balance?.pending)} note="Liberando nos próximos dias" />
            </div>
            {partial && <p className="text-xs text-orange-400">Muitas vendas nos últimos 90 dias: o total do mês pode estar incompleto.</p>}

            <div className="gradient-card border border-border rounded-xl overflow-hidden">
                <div className="p-4 border-b border-border flex items-center justify-between">
                    <h2 className="font-semibold text-foreground flex items-center gap-2">
                        <History className="w-5 h-5 text-primary" /> Histórico de Vendas Recentes
                    </h2>
                    <button onClick={reload} aria-label="Atualizar" className="p-2 text-muted-foreground hover:text-primary transition-all rounded-lg hover:bg-primary/10">
                        <RefreshCcw className="w-4 h-4" />
                    </button>
                </div>
                <div className="overflow-x-auto">
                    <table className="w-full">
                        <thead>
                            <tr className="border-b border-border bg-secondary/30 text-xs font-semibold text-muted-foreground uppercase">
                                <th className="text-left px-4 py-4">Status</th>
                                <th className="text-left px-4 py-4">Cliente</th>
                                <th className="text-left px-4 py-4">Valor</th>
                                <th className="text-left px-4 py-4">Data</th>
                                <th className="text-right px-4 py-4">Ação Financeira</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                            {sales.length === 0 ? (
                                <tr><td colSpan={5} className="py-12 text-center text-muted-foreground text-sm italic">Nenhuma venda nos últimos 90 dias.</td></tr>
                            ) : sales.map(sale => (
                                <tr key={sale.id} className="hover:bg-secondary/20 transition-colors">
                                    <td className="px-4 py-4">
                                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${sale.paid ? 'bg-emerald-500 text-black' : sale.status === 'refunded' ? 'bg-red-500 text-white' : 'bg-gray-500 text-white'}`}>
                                            {STATUS[sale.status] || sale.status}
                                        </span>
                                    </td>
                                    <td className="px-4 py-4">
                                        <div className="text-sm font-medium text-foreground">{sale.name}</div>
                                        <div className="text-[11px] text-muted-foreground">{sale.email}</div>
                                    </td>
                                    <td className="px-4 py-4">
                                        <div className="text-sm font-bold text-foreground">{money(sale.grossCents)}</div>
                                        <div className="text-[10px] text-muted-foreground">ID: {sale.id}</div>
                                    </td>
                                    <td className="px-4 py-4 text-xs text-muted-foreground">{sale.createdAt ? formatDate(sale.createdAt) : '—'}</td>
                                    <td className="px-4 py-4 text-right">
                                        {sale.paid && (
                                            <button
                                                onClick={() => refund(sale.id)}
                                                disabled={refunding === sale.id}
                                                className="text-xs font-bold text-red-500 hover:text-red-400 px-3 py-1.5 border border-red-500/20 rounded-lg hover:bg-red-500/10 transition-all flex items-center gap-1 ml-auto"
                                            >
                                                {refunding === sale.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCcw className="w-3 h-3" />}
                                                Reembolsar
                                            </button>
                                        )}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>

            <div className="bg-primary/5 border border-primary/20 rounded-xl p-5 flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-primary shrink-0 mt-0.5" />
                <div>
                    <h4 className="text-sm font-bold text-primary mb-1">Dica de Segurança</h4>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                        O <strong>Reembolso</strong> devolve o dinheiro na Kiwify na hora e não tem como desfazer. Confira a venda antes de clicar.
                    </p>
                </div>
            </div>
        </div>
    )
}
