import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * Peças de layout do painel, para todas as telas terem o mesmo visual:
 * fundo claro, cartões brancos com borda fina, títulos sem MAIÚSCULAS.
 */

export function PageShell({ children, className, wide }: { children: ReactNode; className?: string; wide?: boolean }) {
    return (
        <div className={cn('p-4 sm:p-6 lg:p-8 space-y-6 mx-auto', wide ? 'max-w-[1600px]' : 'max-w-[1400px]', className)}>
            {children}
        </div>
    )
}

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
    return (
        <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div className="min-w-0">
                <h1 className="text-2xl font-semibold text-slate-900 tracking-tight">{title}</h1>
                {description && <p className="text-sm text-slate-500 mt-1 max-w-2xl">{description}</p>}
            </div>
            {actions && <div className="flex items-center gap-2 flex-wrap shrink-0">{actions}</div>}
        </header>
    )
}

export const cardClass = 'bg-white border border-slate-200 rounded-xl shadow-[0_1px_2px_rgba(16,24,40,0.04)]'

export function Card({ children, className }: { children: ReactNode; className?: string }) {
    return <div className={cn(cardClass, 'p-5', className)}>{children}</div>
}

export function StatCard({ label, value, tone = 'slate', hint }: { label: string; value: ReactNode; tone?: 'slate' | 'emerald' | 'amber' | 'rose'; hint?: ReactNode }) {
    const color = { slate: 'text-slate-900', emerald: 'text-emerald-700', amber: 'text-amber-600', rose: 'text-rose-600' }[tone]
    return (
        <div className={cn(cardClass, 'p-4')}>
            <p className="text-[13px] font-medium text-slate-500">{label}</p>
            <p className={cn('text-xl sm:text-2xl font-semibold tracking-tight mt-1 tabular-nums', color)}>{value}</p>
            {hint && <p className="text-xs text-slate-400 mt-1">{hint}</p>}
        </div>
    )
}

export function EmptyState({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
    return (
        <div className={cn(cardClass, 'py-14 px-6 text-center')}>
            <div className="w-12 h-12 mx-auto mb-3 rounded-xl bg-slate-50 ring-1 ring-slate-100 flex items-center justify-center text-slate-400">{icon}</div>
            <p className="font-medium text-slate-900">{title}</p>
            {children && <p className="text-sm text-slate-500 mt-1 max-w-sm mx-auto">{children}</p>}
        </div>
    )
}

export const buttonClass = {
    primary: 'inline-flex items-center justify-center gap-2 h-9 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium transition-colors disabled:opacity-50',
    secondary: 'inline-flex items-center justify-center gap-2 h-9 px-3.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-medium transition-colors disabled:opacity-50',
}
