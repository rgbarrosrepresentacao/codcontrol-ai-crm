'use client';

import { useState, useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import { Tooltip, ResponsiveContainer, PieChart, Pie, Cell } from 'recharts';
import {
    Target, Brain, Zap, AlertTriangle, TrendingUp, Search,
    ArrowLeft, Calendar, Info, CheckCircle2, XCircle, HelpCircle, type LucideIcon
} from 'lucide-react';
import Link from 'next/link';
import { PageShell, PageHeader, EmptyState, cardClass } from '@/components/ui/page';
import { cn } from '@/lib/utils';

const fmtTime = (d: string) => new Date(d).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
const fmtDateTime = (d: string) => new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });

function Stat({ icon: Icon, tone, label, value, badge }: { icon: LucideIcon; tone: string; label: string; value: number; badge?: string }) {
    return (
        <div className={cn(cardClass, 'p-5')}>
            <div className="flex items-center justify-between mb-4">
                <div className={cn('w-8 h-8 rounded-lg ring-1 flex items-center justify-center', tone)}>
                    <Icon size={16} />
                </div>
                {badge && <span className="text-xs font-medium text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md">{badge}</span>}
            </div>
            <p className="text-[13px] font-medium text-slate-600">{label}</p>
            <p className="text-2xl font-semibold text-slate-900 tracking-tight tabular-nums mt-1">{value}</p>
        </div>
    );
}

export default function CampaignPerformancePage() {
    const [loading, setLoading] = useState(true);
    const [logs, setLogs] = useState<any[]>([]);
    const [stats, setStats] = useState({
        total: 0,
        highConfidence: 0,
        mediumConfidence: 0,
        lowConfidence: 0,
        successRate: 0
    });
    const [campaignDistribution, setCampaignDistribution] = useState<any[]>([]);

    useEffect(() => {
        fetchData();
    }, []);

    async function fetchData() {
        setLoading(true);
        try {
            const { data: { user } } = await supabase.auth.getUser();
            if (!user) return;

            // Busca as classificações dos últimos 7 dias
            const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
            const { data: logsData } = await supabase
                .from('campaign_intelligence_logs')
                .select(`
                    *,
                    campaigns (name)
                `)
                .eq('user_id', user.id)
                .gte('created_at', since)
                .order('created_at', { ascending: false })
                .limit(500);

            if (logsData) {
                setLogs(logsData);
                calculateStats(logsData);
            }
        } catch (error) {
            console.error('Error fetching performance data:', error);
        } finally {
            setLoading(false);
        }
    }

    function calculateStats(data: any[]) {
        const total = data.length;
        if (total === 0) return;

        const high = data.filter(l => l.confidence_score >= 85).length;
        const medium = data.filter(l => l.confidence_score >= 60 && l.confidence_score < 85).length;
        const low = data.filter(l => l.confidence_score < 60).length;

        setStats({
            total,
            highConfidence: high,
            mediumConfidence: medium,
            lowConfidence: low,
            successRate: Math.round((high / total) * 100)
        });

        // Agrupa por campanha
        const distribution: any = {};
        data.forEach(l => {
            const name = l.campaigns?.name || 'Sem campanha';
            distribution[name] = (distribution[name] || 0) + 1;
        });

        setCampaignDistribution(Object.keys(distribution).map(name => ({
            name,
            value: distribution[name]
        })));
    }

    const COLORS = ['#10b981', '#f59e0b', '#ef4444', '#8b5cf6'];

    if (loading) {
        return (
            <div className="flex items-center justify-center min-h-[400px]">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-emerald-600"></div>
            </div>
        );
    }

    return (
        <PageShell>
            <div className="space-y-3">
                <Link href="/dashboard/ia/campanhas" className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-900 transition-colors">
                    <ArrowLeft size={15} />
                    Voltar para Campanhas
                </Link>
                <PageHeader
                    title="Desempenho das campanhas"
                    description="Como a IA está escolhendo a campanha certa para cada cliente que chega."
                    actions={
                        <span className="inline-flex items-center gap-2 h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-600">
                            <Calendar size={15} className="text-slate-400" />
                            Últimos 7 dias
                        </span>
                    }
                />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <Stat icon={Target} tone="bg-emerald-50 text-emerald-600 ring-emerald-100" label="Mensagens classificadas" value={stats.total}
                    badge={stats.total > 0 ? `${stats.successRate}% com certeza alta` : undefined} />
                <Stat icon={Zap} tone="bg-sky-50 text-sky-600 ring-sky-100" label="Certeza alta (85% ou mais)" value={stats.highConfidence} />
                <Stat icon={AlertTriangle} tone="bg-amber-50 text-amber-600 ring-amber-100" label="Em dúvida (60% a 84%)" value={stats.mediumConfidence} />
                <Stat icon={TrendingUp} tone="bg-slate-50 text-slate-500 ring-slate-100" label="Com origem identificada" value={logs.filter(l => l.origin_source).length} />
            </div>

            {logs.length === 0 ? (
                <EmptyState icon={<Brain size={22} />} title="Nenhuma classificação nos últimos 7 dias">
                    Quando clientes mandarem mensagem, a IA mostra aqui qual campanha escolheu e por quê.
                </EmptyState>
            ) : (
            <>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className={cn(cardClass, 'p-5')}>
                    <h3 className="text-[15px] font-semibold text-slate-900 mb-4 flex items-center gap-2">
                        <Brain size={17} className="text-emerald-600" />
                        Clientes por campanha
                    </h3>
                    <div className="h-[260px] w-full">
                        <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 320, height: 260 }}>
                            <PieChart>
                                <Pie
                                    data={campaignDistribution}
                                    cx="50%"
                                    cy="50%"
                                    innerRadius={60}
                                    outerRadius={100}
                                    paddingAngle={campaignDistribution.length > 1 ? 3 : 0}
                                    dataKey="value"
                                    stroke="#fff"
                                >
                                    {campaignDistribution.map((entry, index) => (
                                        <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                                    ))}
                                </Pie>
                                <Tooltip
                                    contentStyle={{ backgroundColor: '#fff', border: '1px solid #e2e8f0', borderRadius: '8px', fontSize: 12 }}
                                    itemStyle={{ color: '#0f172a' }}
                                />
                            </PieChart>
                        </ResponsiveContainer>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 justify-center">
                        {campaignDistribution.map((entry, index) => (
                            <div key={index} className="flex items-center gap-2">
                                <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: COLORS[index % COLORS.length] }}></div>
                                <span className="text-xs text-slate-600">{entry.name} <span className="text-slate-400">({entry.value})</span></span>
                            </div>
                        ))}
                    </div>
                </div>

                <div className={cn(cardClass, 'p-5')}>
                    <h3 className="text-[15px] font-semibold text-slate-900 mb-4 flex items-center gap-2">
                        <Info size={17} className="text-sky-600" />
                        Por que a IA escolheu
                    </h3>
                    <div className="space-y-3 max-h-[330px] overflow-y-auto pr-1">
                        {logs.slice(0, 10).map((log, index) => (
                            <div key={index} className="p-3 bg-slate-50 rounded-lg">
                                <div className="flex items-center justify-between gap-2 mb-1">
                                    <span className="text-xs font-medium text-emerald-700 truncate">{log.campaigns?.name || 'Sem campanha'}</span>
                                    <span className="text-xs text-slate-400 shrink-0">{fmtTime(log.created_at)}</span>
                                </div>
                                <p className="text-[13px] text-slate-800 italic">&ldquo;{log.message}&rdquo;</p>
                                <div className="mt-2 flex items-center gap-2">
                                    <div className="flex-1 h-1.5 bg-slate-200 rounded-full overflow-hidden">
                                        <div
                                            className="h-full bg-emerald-500 rounded-full"
                                            style={{ width: `${log.confidence_score}%` }}
                                        ></div>
                                    </div>
                                    <span className="text-xs font-medium text-slate-600 tabular-nums">{log.confidence_score}%</span>
                                </div>
                                {log.reason && <p className="mt-1.5 text-xs text-slate-500">{log.reason}</p>}
                            </div>
                        ))}
                    </div>
                </div>
            </div>

            <div className={cn(cardClass, 'overflow-hidden')}>
                <div className="px-5 py-4 border-b border-slate-100">
                    <h3 className="text-[15px] font-semibold text-slate-900 flex items-center gap-2">
                        <Search size={17} className="text-slate-400" />
                        Histórico de decisões
                    </h3>
                </div>
                <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse min-w-[720px]">
                        <thead>
                            <tr className="bg-slate-50 text-slate-500 text-xs font-medium">
                                <th className="px-5 py-3">Situação</th>
                                <th className="px-5 py-3">Mensagem</th>
                                <th className="px-5 py-3">Campanha</th>
                                <th className="px-5 py-3">Certeza</th>
                                <th className="px-5 py-3">Origem</th>
                                <th className="px-5 py-3">Data e hora</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                            {logs.slice(0, 20).map((log, index) => (
                                <tr key={index} className="hover:bg-slate-50/60 transition-colors group">
                                    <td className="px-5 py-3">
                                        {log.confidence_score >= 85 ? (
                                            <div className="flex items-center gap-1.5 text-emerald-700">
                                                <CheckCircle2 size={14} />
                                                <span className="text-xs font-medium">Escolhida</span>
                                            </div>
                                        ) : log.confidence_score >= 60 ? (
                                            <div className="flex items-center gap-1.5 text-amber-600">
                                                <HelpCircle size={14} />
                                                <span className="text-xs font-medium">Confirmar</span>
                                            </div>
                                        ) : (
                                            <div className="flex items-center gap-1.5 text-slate-500">
                                                <XCircle size={14} />
                                                <span className="text-xs font-medium">Neutra</span>
                                            </div>
                                        )}
                                    </td>
                                    <td className="px-5 py-3">
                                        <p className="text-sm text-slate-700 max-w-[300px] truncate group-hover:whitespace-normal group-hover:overflow-visible group-hover:max-w-none">
                                            {log.message}
                                        </p>
                                    </td>
                                    <td className="px-5 py-3 text-sm text-slate-900 font-medium">
                                        {log.campaigns?.name || '—'}
                                    </td>
                                    <td className="px-5 py-3">
                                        <span className={`text-sm font-medium tabular-nums ${
                                            log.confidence_score >= 85 ? 'text-emerald-700' :
                                            log.confidence_score >= 60 ? 'text-amber-600' : 'text-slate-500'
                                        }`}>
                                            {log.confidence_score}%
                                        </span>
                                    </td>
                                    <td className="px-5 py-3">
                                        <span className="text-xs text-slate-600 bg-slate-100 px-2 py-0.5 rounded-md">
                                            {log.origin_source || 'Direto'}
                                        </span>
                                    </td>
                                    <td className="px-5 py-3 text-xs text-slate-500 whitespace-nowrap">
                                        {fmtDateTime(log.created_at)}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>
            </>
            )}
        </PageShell>
    );
}
