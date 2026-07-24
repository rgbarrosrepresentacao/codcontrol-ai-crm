import { TrendingUp, Clock, MessageSquare, Zap } from 'lucide-react';
import { cn } from '@/lib/utils';

interface PerformanceScoreProps {
    score: number;
    responseTime: string;
    answeredRate: number;
    activityScore: number;
}

export function PerformanceScore({ score, responseTime, answeredRate, activityScore }: PerformanceScoreProps) {
    const getColor = (val: number) => {
        if (val >= 80) return { text: 'text-emerald-600', bar: 'bg-emerald-500', badge: 'bg-emerald-50 text-emerald-700 border-emerald-200', label: 'Excelente' };
        if (val >= 50) return { text: 'text-amber-600', bar: 'bg-amber-500', badge: 'bg-amber-50 text-amber-700 border-amber-200', label: 'Regular' };
        return { text: 'text-rose-600', bar: 'bg-rose-500', badge: 'bg-rose-50 text-rose-700 border-rose-200', label: 'Baixo' };
    };

    const c = getColor(score);

    return (
        <div className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-sm">
            {/* Header */}
            <div className="flex items-center justify-between mb-4">
                <div>
                    <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-0.5">Score</p>
                    <h3 className="font-extrabold text-base text-slate-900">Performance</h3>
                </div>
                <div className={cn("px-2.5 py-0.5 rounded-full text-xs font-bold border", c.badge)}>
                    {c.label}
                </div>
            </div>

            {/* Score Display */}
            <div className="flex items-center gap-4 mb-5">
                <div className={cn("text-5xl font-black tabular-nums leading-none tracking-tight", c.text)}>
                    {score}
                </div>
                <div className="flex flex-col gap-1.5 flex-1">
                    <div className="text-xs text-slate-500 font-bold">/ 100 pontos de eficiência</div>
                    <div className="h-3 w-full bg-slate-100 rounded-full overflow-hidden border border-slate-200">
                        <div
                            className={cn("h-full rounded-full transition-all duration-1000", c.bar)}
                            style={{ width: `${score}%` }}
                        />
                    </div>
                </div>
            </div>

            {/* Metrics Breakdown */}
            <div className="space-y-3 border-t border-slate-100 pt-4">
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-lg bg-amber-50 flex items-center justify-center border border-amber-200/60">
                            <Clock className="w-4 h-4 text-amber-600" />
                        </div>
                        <span className="text-xs font-bold text-slate-600">Tempo Médio</span>
                    </div>
                    <span className="text-sm font-extrabold text-slate-900">{responseTime}</span>
                </div>

                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-lg bg-blue-50 flex items-center justify-center border border-blue-200/60">
                            <MessageSquare className="w-4 h-4 text-blue-600" />
                        </div>
                        <span className="text-xs font-bold text-slate-600">Taxa de Resposta</span>
                    </div>
                    <span className="text-sm font-extrabold text-slate-900">{answeredRate}%</span>
                </div>

                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-lg bg-purple-50 flex items-center justify-center border border-purple-200/60">
                            <Zap className="w-4 h-4 text-purple-600" />
                        </div>
                        <span className="text-xs font-bold text-slate-600">Atividade do Sistema</span>
                    </div>
                    <span className="text-sm font-extrabold text-slate-900">{activityScore}%</span>
                </div>
            </div>
        </div>
    );
}
