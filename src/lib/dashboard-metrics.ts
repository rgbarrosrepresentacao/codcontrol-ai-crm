/**
 * Contas do dashboard feitas com dados reais (pedidos e mensagens).
 * Funções puras, testadas em dashboard-metrics.test.ts.
 */

export interface DashMessage {
    conversation_id: string | null;
    instance_id?: string | null;
    from_me: boolean;
    created_at: string;
}

export interface DashOrder {
    created_at: string;
    status: string;
    total_price: number | string | null;
}

export interface DashInstance {
    status?: string | null;
    provider_type?: string | null;
    meta_status?: string | null;
}

/** Respostas que demoram mais que isso (ex.: cliente voltou no dia seguinte) não entram na média. */
const MAX_RESPONSE_SECONDS = 6 * 3600;

/**
 * Tempo médio entre a cliente mandar mensagem e a primeira resposta da loja (IA ou pessoa).
 * Várias mensagens seguidas da cliente contam a partir da primeira delas.
 */
export function averageResponseSeconds(messages: DashMessage[]): { avg: number | null; count: number } {
    const byConv = new Map<string, DashMessage[]>();
    for (const m of messages) {
        if (!m.conversation_id) continue;
        const list = byConv.get(m.conversation_id) || [];
        list.push(m);
        byConv.set(m.conversation_id, list);
    }
    let total = 0;
    let count = 0;
    for (const list of byConv.values()) {
        list.sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
        let waitingSince: number | null = null;
        for (const m of list) {
            const t = Date.parse(m.created_at);
            if (!m.from_me) {
                if (waitingSince === null) waitingSince = t;
            } else if (waitingSince !== null) {
                const secs = (t - waitingSince) / 1000;
                if (secs >= 0 && secs <= MAX_RESPONSE_SECONDS) {
                    total += secs;
                    count++;
                }
                waitingSince = null;
            }
        }
    }
    return { avg: count ? total / count : null, count };
}

/** "45s", "1min 20s", "2h 05min"; sem dados → "—". */
export function formatDuration(seconds: number | null): string {
    if (seconds === null || !isFinite(seconds)) return '—';
    const s = Math.round(seconds);
    if (s < 60) return `${s}s`;
    if (s < 3600) {
        const rest = s % 60;
        return rest ? `${Math.floor(s / 60)}min ${rest}s` : `${Math.floor(s / 60)}min`;
    }
    return `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}min`;
}

/** Variação em % (null quando não dá para comparar: ontem foi zero). */
export function percentChange(current: number, previous: number): number | null {
    if (!previous) return null;
    return Math.round(((current - previous) / previous) * 100);
}

const SP_TZ = 'America/Sao_Paulo';

/** Dia (AAAA-MM-DD) no horário de Brasília. */
export function dayKey(date: Date | string): string {
    return new Intl.DateTimeFormat('en-CA', { timeZone: SP_TZ, year: 'numeric', month: '2-digit', day: '2-digit' })
        .format(typeof date === 'string' ? new Date(date) : date);
}

/** Início do dia de hoje no horário de Brasília (Brasil não tem horário de verão desde 2019: UTC-3). */
export function startOfTodaySP(now: Date = new Date()): Date {
    return new Date(`${dayKey(now)}T00:00:00-03:00`);
}

export interface SalesSummary {
    todayCount: number;
    todayValue: number;
    yesterdayCount: number;
    yesterdayValue: number;
    toLaunch: number;
    last7: { day: string; label: string; pedidos: number; valor: number }[];
}

const isSale = (o: DashOrder) => o.status !== 'cancelado' && o.status !== 'aguardando_pagamento';
const value = (o: DashOrder) => Number(o.total_price) || 0;

/** Pedidos e valores de hoje, ontem e dos últimos 7 dias (cancelados ficam de fora). */
export function salesSummary(orders: DashOrder[], now: Date = new Date()): SalesSummary {
    const today = dayKey(now);
    const yesterday = dayKey(new Date(startOfTodaySP(now).getTime() - 12 * 3600 * 1000));
    const days: SalesSummary['last7'] = [];
    for (let i = 6; i >= 0; i--) {
        const d = new Date(startOfTodaySP(now).getTime() - i * 86400000 + 12 * 3600 * 1000);
        const key = dayKey(d);
        const label = new Intl.DateTimeFormat('pt-BR', { timeZone: SP_TZ, weekday: 'short', day: '2-digit' }).format(d).replace('.', '');
        days.push({ day: key, label, pedidos: 0, valor: 0 });
    }
    const s: SalesSummary = { todayCount: 0, todayValue: 0, yesterdayCount: 0, yesterdayValue: 0, toLaunch: 0, last7: days };
    for (const o of orders) {
        if (o.status === 'lancar') s.toLaunch++;
        if (!isSale(o)) continue;
        const k = dayKey(o.created_at);
        if (k === today) { s.todayCount++; s.todayValue += value(o); }
        if (k === yesterday) { s.yesterdayCount++; s.yesterdayValue += value(o); }
        const slot = days.find(d => d.day === k);
        if (slot) { slot.pedidos++; slot.valor += value(o); }
    }
    return s;
}

/** Número está funcionando? Na Meta vale o último teste de conexão ("verified"). */
export function isInstanceOnline(inst: DashInstance): boolean {
    if (inst.provider_type === 'META') return inst.meta_status === 'verified' || inst.status === 'connected';
    return inst.status === 'connected';
}

/** Conversas que viraram pedido (em %). */
export function conversionRate(orders: number, conversations: number): number | null {
    if (!conversations) return null;
    return Math.round((orders / conversations) * 100);
}
