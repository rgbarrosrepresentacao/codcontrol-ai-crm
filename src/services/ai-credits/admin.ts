/**
 * Créditos de IA — visão do administrador (dono do CodControl).
 * Saldo e gasto de cada cliente, e o resultado da IA para o dono.
 * A conta do próprio administrador fica de fora (ela usa a chave dele e não é cliente).
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { fetchAll, chunk } from '@/lib/fetch-all'
import { creditRates, reaisToMicros, type CreditRates } from './pricing'
import { LOW_BALANCE_MICROS, type AiMode } from './wallet'

export type CustomerStatus = 'ok' | 'acabando' | 'zerado' | 'chave_propria'

export interface AdminCustomerRow {
    userId: string
    name: string
    email: string
    mode: AiMode
    status: CustomerStatus
    balanceMicros: number
    /** Gasto dos últimos 30 dias no valor do cliente (crédito descontado; para chave própria, quanto custaria). */
    spent30Micros: number
    conversations30: number
    lastRechargeAt: string | null
    rechargedTotalMicros: number
    /** Ganhou o presente do teste e nunca recarregou. */
    onlyTrial: boolean
}

export interface AdminSummary {
    /** Dinheiro que entrou em recargas nos últimos 30 dias (já tirando estornos). */
    recharges30Micros: number
    /** Custo real na OpenAI dos clientes em créditos, em reais (câmbio com folga, sem margem). */
    openaiCost30Micros: number
    /** Recargas − custo na OpenAI. */
    result30Micros: number
    /** Saldo que os clientes ainda têm (já pago, ainda vai gerar custo quando for usado). */
    balancesHeldMicros: number
    trialGifts30Micros: number
    customersCredits: number
    customersOwnKey: number
    lowCount: number
    emptyCount: number
    onlyTrialCount: number
}

type WalletIn = { user_id: string; mode: AiMode; balance_micros: number | string; trial_whatsapp: string | null }
type ProfileIn = { id: string; name: string | null; email: string | null; is_admin?: boolean | null }
type UsageIn = { user_id: string; cost_usd: number | string; charged_micros: number | string; mode: string }
type TxIn = { user_id: string; kind: string; amount_micros: number | string; created_at: string }

export interface AdminInput {
    wallets: WalletIn[]
    profiles: ProfileIn[]
    usage30: UsageIn[]
    transactions: TxIn[]
    conversations30: Map<string, number>
    now: Date
    rates?: CreditRates
}

const n = (v: number | string | null | undefined) => Number(v || 0)

export function statusOf(mode: AiMode, balanceMicros: number): CustomerStatus {
    if (mode !== 'credits') return 'chave_propria'
    if (balanceMicros <= 0) return 'zerado'
    if (balanceMicros < LOW_BALANCE_MICROS) return 'acabando'
    return 'ok'
}

/** Conta pura (testável): monta a lista de clientes e o resumo do dono. */
export function buildAdminCredits(input: AdminInput): { rows: AdminCustomerRow[]; summary: AdminSummary } {
    const rates = input.rates ?? creditRates()
    const since = input.now.getTime() - 30 * 86_400_000
    const profiles = new Map(input.profiles.map(p => [p.id, p]))
    const isCustomer = (userId: string) => !profiles.get(userId)?.is_admin

    const spent = new Map<string, number>()
    let openaiCostUsd = 0
    for (const u of input.usage30) {
        if (!isCustomer(u.user_id)) continue
        const value = u.mode === 'credits' ? n(u.charged_micros) : Math.round(n(u.cost_usd) * rates.usdBrl * (1 + rates.margin) * 1_000_000)
        spent.set(u.user_id, (spent.get(u.user_id) || 0) + value)
        if (u.mode === 'credits') openaiCostUsd += n(u.cost_usd)
    }

    const lastRecharge = new Map<string, string>()
    const rechargedTotal = new Map<string, number>()
    let recharges30 = 0, gifts30 = 0
    for (const t of input.transactions) {
        if (!isCustomer(t.user_id)) continue
        const amount = n(t.amount_micros)
        const recent = new Date(t.created_at).getTime() >= since
        if (t.kind === 'recarga' || t.kind === 'estorno') {
            rechargedTotal.set(t.user_id, (rechargedTotal.get(t.user_id) || 0) + amount)
            if (recent) recharges30 += amount
        }
        if (t.kind === 'recarga') {
            const prev = lastRecharge.get(t.user_id)
            if (!prev || t.created_at > prev) lastRecharge.set(t.user_id, t.created_at)
        }
        if (t.kind === 'bonus_teste' && recent) gifts30 += amount
    }

    const rows: AdminCustomerRow[] = input.wallets
        .filter(w => isCustomer(w.user_id))
        .map(w => {
            const p = profiles.get(w.user_id)
            const balance = n(w.balance_micros)
            const totalRecharged = rechargedTotal.get(w.user_id) || 0
            return {
                userId: w.user_id,
                name: p?.name || 'Sem nome',
                email: p?.email || '',
                mode: w.mode,
                status: statusOf(w.mode, balance),
                balanceMicros: balance,
                spent30Micros: spent.get(w.user_id) || 0,
                conversations30: input.conversations30.get(w.user_id) || 0,
                lastRechargeAt: lastRecharge.get(w.user_id) || null,
                rechargedTotalMicros: totalRecharged,
                onlyTrial: w.mode === 'credits' && !!w.trial_whatsapp && totalRecharged <= 0,
            }
        })
        // quem precisa de atenção primeiro: zerados, acabando, depois quem gasta mais
        .sort((a, b) => {
            const rank: Record<CustomerStatus, number> = { zerado: 0, acabando: 1, ok: 2, chave_propria: 3 }
            return rank[a.status] - rank[b.status] || b.spent30Micros - a.spent30Micros
        })

    const openaiCost30Micros = Math.round(openaiCostUsd * rates.usdBrl * 1_000_000)
    const credits = rows.filter(r => r.mode === 'credits')
    return {
        rows,
        summary: {
            recharges30Micros: recharges30,
            openaiCost30Micros,
            result30Micros: recharges30 - openaiCost30Micros,
            balancesHeldMicros: credits.reduce((s, r) => s + Math.max(0, r.balanceMicros), 0),
            trialGifts30Micros: gifts30,
            customersCredits: credits.length,
            customersOwnKey: rows.length - credits.length,
            lowCount: rows.filter(r => r.status === 'acabando').length,
            emptyCount: rows.filter(r => r.status === 'zerado').length,
            onlyTrialCount: rows.filter(r => r.onlyTrial).length,
        },
    }
}

/** Busca tudo no banco (em partes de 1.000 linhas) e monta a visão do administrador. */
export async function adminCreditsOverview(client: SupabaseClient, now = new Date()) {
    const since = new Date(now.getTime() - 30 * 86_400_000).toISOString()
    const profiles = await fetchAll<ProfileIn>((a, b) => client.from('profiles').select('id, name, email, is_admin').order('id').range(a, b))
    const adminIds = profiles.filter(p => p.is_admin).map(p => p.id)
    const [wallets, usage, transactions] = await Promise.all([
        fetchAll<WalletIn>((a, b) => client.from('ai_wallets').select('user_id, mode, balance_micros, trial_whatsapp').order('user_id').range(a, b)),
        // o uso da conta do dono é o maior volume e não entra na conta: nem busca
        fetchAll<UsageIn>((a, b) => {
            let q = client.from('ai_usage').select('user_id, cost_usd, charged_micros, mode').gte('created_at', since)
            if (adminIds.length) q = q.not('user_id', 'in', `(${adminIds.join(',')})`)
            return q.order('id').range(a, b)
        }),
        fetchAll<TxIn>((a, b) => client.from('ai_credit_transactions').select('user_id, kind, amount_micros, created_at').order('id').range(a, b)),
    ])
    const customers = wallets.map(w => w.user_id).filter(id => !adminIds.includes(id))
    return buildAdminCredits({
        wallets, profiles, usage30: usage, transactions,
        conversations30: await conversationsByCustomer(client, customers, since),
        now,
    })
}

/** Conversas atendidas (contatos que receberam resposta) por cliente, no período. */
export async function conversationsByCustomer(client: SupabaseClient, userIds: string[], since: string): Promise<Map<string, number>> {
    const result = new Map<string, number>()
    const ownerOf = new Map<string, string>()
    for (const ids of chunk(userIds, 100)) {
        const instances = await fetchAll<{ id: string; user_id: string }>((a, b) => client.from('whatsapp_instances').select('id, user_id').in('user_id', ids).order('id').range(a, b))
        for (const i of instances) ownerOf.set(i.id, i.user_id)
    }
    const seen = new Set<string>()
    for (const ids of chunk([...ownerOf.keys()], 100)) {
        const msgs = await fetchAll<{ instance_id: string; contact_id: string | null }>((a, b) =>
            client.from('messages').select('instance_id, contact_id').in('instance_id', ids).eq('from_me', true).gte('created_at', since).order('id').range(a, b))
        for (const m of msgs) {
            const user = ownerOf.get(m.instance_id)
            if (!user || !m.contact_id || seen.has(m.contact_id)) continue
            seen.add(m.contact_id)
            result.set(user, (result.get(user) || 0) + 1)
        }
    }
    return result
}

/** Crédito dado à mão pelo administrador (positivo dá, negativo tira; o saldo nunca fica negativo). */
export async function grantManualCredit(client: SupabaseClient, input: { userId: string; reais: number; note: string }): Promise<{ ok: boolean; balanceMicros?: number; error?: string }> {
    if (!Number.isFinite(input.reais) || input.reais === 0 || Math.abs(input.reais) > 1000) return { ok: false, error: 'Valor inválido (até R$ 1.000).' }
    const { data: profile } = await client.from('profiles').select('id').eq('id', input.userId).maybeSingle()
    if (!profile) return { ok: false, error: 'Cliente não encontrado.' }
    const { data, error } = await client.rpc('ai_wallet_credit', {
        p_user: input.userId, p_micros: reaisToMicros(input.reais), p_kind: 'ajuste', p_source: 'admin',
        p_external_id: null, p_note: (input.note || '').trim().slice(0, 200) || 'Crédito dado pelo administrador',
    })
    if (error) return { ok: false, error: 'Não consegui lançar o crédito.' }
    return { ok: true, balanceMicros: Number(data ?? 0) }
}
