'use client'
import { ArrowUpRight, ArrowDownRight, MessageSquare, Clock, FileText, CheckCircle2 } from 'lucide-react'
import { cn } from '@/lib/utils'

export function TabVisaoGeral({ stats, templates, conversations }: any) {
    const recent = [...templates].slice(0, 5)

    const statCards = [
        { label: 'Conversas Abertas', value: stats.conversasAbertas, icon: MessageSquare, color: 'emerald', change: 'dentro das 24h', trend: 'up' },
        { label: 'Fora da Janela 24h', value: stats.foraJanela, icon: Clock, color: 'amber', change: stats.foraJanela > 0 ? `${stats.foraJanela} aguardando` : '0', trend: 'neutral' },
        { label: 'Templates Sincronizados', value: stats.templates, icon: FileText, color: 'blue', change: `${stats.templatesAprovados} aprovados`, trend: 'up' },
        { label: 'Taxa de Aprovação', value: stats.templates > 0 ? `${Math.round((stats.templatesAprovados / stats.templates) * 100)}%` : '—', icon: CheckCircle2, color: 'purple', change: 'templates válidos', trend: 'up' },
    ]

    return (
        <div className="space-y-6">
            {/* Stats */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {statCards.map(card => (
                    <div key={card.label} className="p-5 bg-white border border-slate-200 rounded-3xl space-y-4 shadow-sm hover:border-slate-300 transition-all">
                        <div className="flex items-center justify-between">
                            <div className={cn(
                                'p-2.5 rounded-2xl border',
                                card.color === 'emerald' && 'bg-emerald-50 border-emerald-200 text-emerald-600',
                                card.color === 'amber' && 'bg-amber-50 border-amber-200 text-amber-600',
                                card.color === 'blue' && 'bg-blue-50 border-blue-200 text-blue-600',
                                card.color === 'purple' && 'bg-purple-50 border-purple-200 text-purple-600',
                            )}>
                                <card.icon className="w-5 h-5" />
                            </div>
                            <span className={cn(
                                'text-[10px] font-semibold px-2 py-1 rounded-lg border',
                                card.trend === 'up' ? 'bg-emerald-50 text-emerald-600 border-emerald-200' : 'bg-amber-50 text-amber-600 border-amber-200'
                            )}>
                                {card.change}
                            </span>
                        </div>
                        <div>
                            <p className="text-xs font-semibold text-slate-500">{card.label}</p>
                            <h4 className="text-2xl font-bold text-slate-900 mt-1">{card.value}</h4>
                        </div>
                    </div>
                ))}
            </div>

            {/* Bottom grid */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Templates Recentes */}
                <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-4 shadow-sm">
                    <h3 className="font-bold text-slate-900">Templates Recentes</h3>
                    {recent.length === 0 ? (
                        <p className="text-slate-400 text-sm py-8 text-center">Nenhum template sincronizado ainda.<br/>Clique em "Sincronizar dados" para buscar.</p>
                    ) : (
                        <div className="space-y-2">
                            {recent.map((t: any) => (
                                <div key={t.id} className="flex items-center justify-between p-3 bg-slate-50 border border-slate-100 rounded-xl">
                                    <div>
                                        <p className="text-sm font-semibold text-slate-900">{t.name}</p>
                                        <p className="text-xs text-slate-500">{t.language}</p>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <span className={cn(
                                            'text-[10px] font-bold px-2 py-1 rounded-lg border',
                                            t.category === 'marketing' && 'bg-purple-50 text-purple-600 border-purple-200',
                                            t.category === 'utility' && 'bg-blue-50 text-blue-600 border-blue-200',
                                            t.category === 'authentication' && 'bg-orange-50 text-orange-600 border-orange-200',
                                        )}>
                                            {t.category?.toUpperCase()}
                                        </span>
                                        <StatusBadge status={t.status} />
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {/* Janela 24h resumo */}
                <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-4 shadow-sm">
                    <h3 className="font-bold text-slate-900">Janela de 24h</h3>
                    {!conversations ? (
                        <p className="text-slate-400 text-sm py-8 text-center">Carregando dados...</p>
                    ) : (
                        <div className="space-y-3">
                            <div className="flex items-center justify-between p-4 bg-emerald-50 border border-emerald-200 rounded-2xl">
                                <div>
                                    <p className="text-xs font-semibold text-emerald-700">Janela Aberta</p>
                                    <p className="text-3xl font-black text-emerald-600">{conversations.open}</p>
                                </div>
                                <div className="p-3 rounded-2xl bg-emerald-100 border border-emerald-200">
                                    <CheckCircle2 className="w-6 h-6 text-emerald-600" />
                                </div>
                            </div>
                            <div className="flex items-center justify-between p-4 bg-rose-50 border border-rose-200 rounded-2xl">
                                <div>
                                    <p className="text-xs font-semibold text-rose-700">Fora da Janela</p>
                                    <p className="text-3xl font-black text-rose-600">{conversations.closed}</p>
                                </div>
                                <div className="p-3 rounded-2xl bg-rose-100 border border-rose-200">
                                    <Clock className="w-6 h-6 text-rose-600" />
                                </div>
                            </div>
                            {conversations.closed > 0 && (
                                <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                                    ⚠️ {conversations.closed} conversa(s) fora da janela de 24h. Use templates aprovados para reabrir.
                                </p>
                            )}
                        </div>
                    )}
                </div>
            </div>
        </div>
    )
}

export function StatusBadge({ status }: { status: string }) {
    const map: Record<string, string> = {
        'APPROVED': 'bg-emerald-50 text-emerald-700 border-emerald-200',
        'PENDING': 'bg-amber-50 text-amber-700 border-amber-200',
        'REJECTED': 'bg-rose-50 text-rose-700 border-rose-200',
        'PAUSED': 'bg-slate-100 text-slate-600 border-slate-200',
    }
    const labels: Record<string, string> = {
        'APPROVED': 'Aprovado', 'PENDING': 'Pendente', 'REJECTED': 'Rejeitado', 'PAUSED': 'Pausado'
    }
    return (
        <span className={cn('text-[10px] font-bold px-2 py-1 rounded-lg border', map[status] || 'bg-slate-100 text-slate-600 border-slate-200')}>
            {labels[status] || status}
        </span>
    )
}
