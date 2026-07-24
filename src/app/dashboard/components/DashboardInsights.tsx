import { Lightbulb, TrendingUp, Clock, Zap, CheckCircle2, Activity } from 'lucide-react';
import { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

interface Insight {
    id: string;
    text: string;
    type: 'success' | 'warning' | 'info';
    icon: LucideIcon;
}

interface DashboardInsightsProps {
    insights: Insight[];
}

export function DashboardInsights({ insights }: DashboardInsightsProps) {
    return (
        <div className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-sm">
            <div className="flex items-center gap-2 mb-4">
                <div className="w-8 h-8 rounded-lg bg-amber-50 flex items-center justify-center border border-amber-200/60">
                    <Lightbulb className="w-4 h-4 text-amber-600" />
                </div>
                <h3 className="font-extrabold text-base text-slate-900">Smart Insights</h3>
            </div>

            <div className="space-y-2.5">
                {insights.map((insight) => (
                    <div
                        key={insight.id}
                        className={cn(
                            "p-3 rounded-xl flex items-start gap-3 border transition-colors",
                            insight.type === 'success' ? "bg-emerald-50/60 border-emerald-200/80" :
                            insight.type === 'warning' ? "bg-amber-50/60 border-amber-200/80" :
                            "bg-blue-50/60 border-blue-200/80"
                        )}
                    >
                        <div className={cn(
                            "w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5",
                            insight.type === 'success' ? "bg-emerald-100 text-emerald-700" :
                            insight.type === 'warning' ? "bg-amber-100 text-amber-700" :
                            "bg-blue-100 text-blue-700"
                        )}>
                            <insight.icon className="w-3.5 h-3.5" />
                        </div>
                        <span className={cn(
                            "text-xs font-bold leading-relaxed",
                            insight.type === 'success' ? "text-emerald-900" :
                            insight.type === 'warning' ? "text-amber-900" :
                            "text-blue-900"
                        )}>
                            {insight.text}
                        </span>
                    </div>
                ))}
            </div>

            <div className="mt-4 pt-4 border-t border-slate-100">
                <div className="p-3 bg-teal-50/50 rounded-xl border border-teal-200/60 flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-teal-500/10 flex items-center justify-center shrink-0 border border-teal-500/20">
                        <Zap className="w-4 h-4 text-teal-600" />
                    </div>
                    <div>
                        <div className="text-[10px] font-extrabold text-teal-700 uppercase tracking-wider leading-none">Pro Dica</div>
                        <div className="text-xs font-bold text-slate-700 mt-1 leading-relaxed">
                            Otimize funis no horário de pico (15h–17h).
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

// ─── Daily Summary ───────────────────────────────────────────────────────────
export function DailySummary({
    newServices,
    finishedConversations,
    avgResponseTime,
    peakTime,
}: {
    newServices: number;
    finishedConversations: number;
    avgResponseTime: string;
    peakTime: string;
}) {
    const items = [
        { label: 'Novos Leads', value: newServices, growth: '+12% vs ontem', color: 'text-emerald-600', growthColor: 'text-emerald-600' },
        { label: 'Conversas Finalizadas', value: finishedConversations, growth: '+5% vs ontem', color: 'text-blue-600', growthColor: 'text-emerald-600' },
        { label: 'Tempo Médio de Resposta', value: avgResponseTime, growth: '-2min vs ontem', color: 'text-slate-900', growthColor: 'text-emerald-600' },
        { label: 'Horário de Pico', value: peakTime, growth: 'Estável hoje', color: 'text-slate-900', growthColor: 'text-slate-500' },
    ];

    return (
        <div className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-sm">
            <div className="flex items-center gap-2 mb-4">
                <div className="w-8 h-8 rounded-lg bg-emerald-50 flex items-center justify-center border border-emerald-200/60">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                </div>
                <h3 className="font-extrabold text-base text-slate-900">Resumo do Dia</h3>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                {items.map((item) => (
                    <div key={item.label} className="bg-slate-50/80 rounded-xl p-3.5 border border-slate-200/60 hover:bg-slate-100/60 transition-colors">
                        <div className="text-[10px] uppercase font-bold text-slate-500 tracking-wider mb-1.5 leading-tight">{item.label}</div>
                        <div className={cn("text-xl font-black leading-none mb-1.5", item.color)}>{item.value}</div>
                        <div className={cn("text-[10px] font-extrabold flex items-center gap-1", item.growthColor)}>
                            <TrendingUp className="w-3 h-3" />
                            {item.growth}
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}
