import { LucideIcon, TrendingUp, TrendingDown, Minus } from 'lucide-react';
import { cn } from '@/lib/utils';

interface MetricCardProps {
    label: string;
    value: string | number;
    icon: LucideIcon;
    color: string;
    textColor: string;
    trend?: number | null;
    /** Quando menor é melhor (ex.: tempo de resposta), a cor da variação inverte. */
    lowerIsBetter?: boolean;
    description?: string;
    href?: string;
    animationDelay?: string;
}

export function MetricCard({
    label,
    value,
    icon: Icon,
    color,
    textColor,
    trend,
    lowerIsBetter = false,
    description,
    href,
    animationDelay = '0s',
}: MetricCardProps) {
    const hasTrend = trend !== undefined && trend !== null;
    const good = hasTrend && (lowerIsBetter ? trend < 0 : trend > 0);
    const bad = hasTrend && (lowerIsBetter ? trend > 0 : trend < 0);
    const Wrapper = href ? 'a' : 'div';

    return (
        <Wrapper
            {...(href ? { href } : {})}
            className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-sm hover:shadow-md hover:border-teal-500/30 transition-all duration-200 group relative overflow-hidden flex flex-col justify-between"
            style={{ animationDelay }}
        >
            <div className="flex items-start justify-between mb-3">
                <div className={cn(
                    "w-11 h-11 rounded-xl bg-gradient-to-br flex items-center justify-center transition-transform group-hover:scale-105 shrink-0 shadow-sm",
                    color
                )}>
                    <Icon className="w-5 h-5 text-white" />
                </div>
                {hasTrend && (
                    <div
                        title="Comparado com ontem"
                        className={cn(
                            "flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full shrink-0",
                            good ? "bg-emerald-50 text-emerald-600 border border-emerald-200" :
                            bad ? "bg-rose-50 text-rose-600 border border-rose-200" :
                            "bg-slate-100 text-slate-600 border border-slate-200"
                        )}
                    >
                        {trend > 0 ? <TrendingUp className="w-3 h-3" /> : trend < 0 ? <TrendingDown className="w-3 h-3" /> : <Minus className="w-3 h-3" />}
                        {Math.abs(trend)}%
                    </div>
                )}
            </div>

            <div>
                <div className="text-3xl font-extrabold text-slate-900 tracking-tight leading-none mb-1.5">
                    {value}
                </div>
                <div className="text-slate-700 text-xs font-bold leading-tight">{label}</div>
                {description && (
                    <div className="text-slate-400 text-[11px] mt-1 font-medium">{description}</div>
                )}
            </div>
        </Wrapper>
    );
}
