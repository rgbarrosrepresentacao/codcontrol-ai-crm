import { LucideIcon, TrendingUp, TrendingDown, Minus, ArrowUpRight } from 'lucide-react';
import { cn } from '@/lib/utils';

export type MetricTone = 'emerald' | 'teal' | 'violet' | 'amber' | 'slate' | 'rose';

const TONES: Record<MetricTone, string> = {
    emerald: 'bg-emerald-50 text-emerald-600 ring-emerald-100',
    teal: 'bg-teal-50 text-teal-600 ring-teal-100',
    violet: 'bg-violet-50 text-violet-600 ring-violet-100',
    amber: 'bg-amber-50 text-amber-600 ring-amber-100',
    slate: 'bg-slate-50 text-slate-500 ring-slate-100',
    rose: 'bg-rose-50 text-rose-600 ring-rose-100',
};

interface MetricCardProps {
    label: string;
    value: string | number;
    icon: LucideIcon;
    tone?: MetricTone;
    trend?: number | null;
    /** Quando menor é melhor (ex.: tempo de resposta), a cor da variação inverte. */
    lowerIsBetter?: boolean;
    description?: string;
    href?: string;
}

export function MetricCard({
    label,
    value,
    icon: Icon,
    tone = 'emerald',
    trend,
    lowerIsBetter = false,
    description,
    href,
}: MetricCardProps) {
    const hasTrend = trend !== undefined && trend !== null;
    const good = hasTrend && (lowerIsBetter ? trend < 0 : trend > 0);
    const bad = hasTrend && (lowerIsBetter ? trend > 0 : trend < 0);
    const Wrapper = href ? 'a' : 'div';

    return (
        <Wrapper
            {...(href ? { href } : {})}
            className={cn(
                'group relative bg-white border border-slate-200 rounded-xl p-4 sm:p-5 shadow-[0_1px_2px_rgba(16,24,40,0.04)] flex flex-col gap-4 transition-colors',
                href && 'hover:border-emerald-300',
            )}
        >
            <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                    <div className={cn('w-8 h-8 rounded-lg ring-1 flex items-center justify-center shrink-0', TONES[tone])}>
                        <Icon className="w-4 h-4" />
                    </div>
                    <span className="text-[13px] font-medium text-slate-600 leading-tight">{label}</span>
                </div>
                {href && <ArrowUpRight className="w-4 h-4 text-slate-300 group-hover:text-emerald-600 transition-colors shrink-0" />}
            </div>

            <div>
                <div className="flex items-end gap-2 flex-wrap">
                    <span className="text-2xl sm:text-[28px] font-semibold text-slate-900 tracking-tight leading-none tabular-nums">{value}</span>
                    {hasTrend && (
                        <span
                            title="Comparado com ontem"
                            className={cn(
                                'inline-flex items-center gap-0.5 text-xs font-medium px-1.5 py-0.5 rounded-md mb-0.5',
                                good ? 'bg-emerald-50 text-emerald-700' : bad ? 'bg-rose-50 text-rose-700' : 'bg-slate-100 text-slate-600',
                            )}
                        >
                            {trend > 0 ? <TrendingUp className="w-3 h-3" /> : trend < 0 ? <TrendingDown className="w-3 h-3" /> : <Minus className="w-3 h-3" />}
                            {Math.abs(trend)}%
                        </span>
                    )}
                </div>
                {description && <div className="text-xs text-slate-500 mt-1.5">{description}</div>}
            </div>
        </Wrapper>
    );
}
