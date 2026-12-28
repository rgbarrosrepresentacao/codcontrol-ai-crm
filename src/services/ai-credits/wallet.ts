/**
 * Créditos de IA — carteira de cada cliente.
 *
 * Dois jeitos de usar a IA:
 *  - "own_key": o cliente cola a própria chave da OpenAI (como sempre foi);
 *  - "credits": o CodControl cria um projeto só dele na OpenAI do dono do sistema
 *    (precisa de OPENAI_ADMIN_KEY no servidor) e cada uso desconta do saldo
 *    pré-pago que ele recarrega dentro do CodControl.
 *
 * Nada aqui lança erro para quem chama: falha de crédito nunca derruba o atendimento.
 */
import { createHash } from 'node:crypto'
import { fetchAll, chunk } from '@/lib/fetch-all'
import type { SupabaseClient } from '@supabase/supabase-js'
import { getSupabaseAdmin } from '@/lib/supabase-admin'
import { encrypt, decrypt } from '@/lib/crypto'
import { AI_CREDIT_PACKS, AI_TRIAL_BONUS_REAIS } from '@/lib/offers'
import { NotificationService, type AlertChannel } from '@/services/whatsapp/notifications'
import { notifyUser } from '@/services/push/push'
import {
    conversationsFor, durationLabel, estimate, formatMicros, reaisToMicros, usdToCustomerMicros, creditForPayment,
    type Estimate, type UsageHistory,
} from './pricing'

export type AiMode = 'own_key' | 'credits'

export interface WalletRow {
    user_id: string
    mode: AiMode
    balance_micros: number
    grace_used_micros: number
    key_hash: string | null
    trial_whatsapp: string | null
    low_alert_at: string | null
    empty_alert_at: string | null
}

/** Com saldo zero, a IA ainda termina conversas em andamento até este limite (o dono absorve). */
export const GRACE_CAP_MICROS = reaisToMicros(2)
/** Conversa "em andamento": a loja respondeu essa cliente nas últimas 3 horas. */
export const ACTIVE_CONVERSATION_MS = 3 * 60 * 60 * 1000
/** Abaixo disto, avisa o dono que o crédito está acabando. */
export const LOW_BALANCE_MICROS = reaisToMicros(5)

const db = (): SupabaseClient => getSupabaseAdmin()
export const hashKey = (key: string) => createHash('sha256').update(key.trim()).digest('hex')
export const creditsAvailable = (env: Record<string, string | undefined> = process.env) => !!(env.OPENAI_ADMIN_KEY || '').trim()

export async function getWallet(client: SupabaseClient, userId: string): Promise<WalletRow | null> {
    const { data } = await client.from('ai_wallets').select('*').eq('user_id', userId).maybeSingle()
    return (data as WalletRow | null) ?? null
}

/* ─── Projeto e chave de cada cliente na OpenAI do dono ─────────────────────── */

const OPENAI_ADMIN = 'https://api.openai.com/v1/organization'
const provisioning = new Map<string, Promise<string | null>>()

async function adminPost(path: string, body: unknown): Promise<any> {
    const res = await fetch(`${OPENAI_ADMIN}${path}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${(process.env.OPENAI_ADMIN_KEY || '').trim()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    })
    if (!res.ok) throw new Error(`OpenAI admin ${path} respondeu ${res.status}: ${(await res.text()).slice(0, 200).replace(/sk-[A-Za-z0-9_\-*]+/g, 'sk-***')}`)
    return res.json()
}

/** Cria (uma vez) o projeto do cliente na OpenAI e guarda a chave cifrada. Devolve a chave, ou null se não deu. */
export async function provisionProjectKey(client: SupabaseClient, userId: string, label: string): Promise<string | null> {
    const running = provisioning.get(userId)
    if (running) return running
    const job = (async () => {
        try {
            const { data: existing } = await client.from('ai_wallet_keys').select('key_encrypted, archived_at').eq('user_id', userId).maybeSingle()
            if (existing && !existing.archived_at) return decrypt(existing.key_encrypted)
            if (!creditsAvailable()) return null
            const project = await adminPost('/projects', { name: `CodControl - ${label}`.slice(0, 60) })
            const account = await adminPost(`/projects/${project.id}/service_accounts`, { name: 'codcontrol' })
            const key: string | undefined = account?.api_key?.value
            if (!key) throw new Error('a OpenAI não devolveu a chave do projeto')
            await client.from('ai_wallet_keys').upsert({
                user_id: userId, openai_project_id: project.id, openai_service_account_id: account.id ?? null,
                key_encrypted: encrypt(key), archived_at: null,
            }, { onConflict: 'user_id' })
            await client.from('ai_wallets').update({ key_hash: hashKey(key), updated_at: new Date().toISOString() }).eq('user_id', userId)
            console.log(`[AI_CREDITS] Projeto criado na OpenAI para a conta ${userId}.`)
            return key
        } catch (err) {
            console.error('[AI_CREDITS] Não consegui criar o projeto na OpenAI:', err instanceof Error ? err.message : err)
            return null
        } finally {
            provisioning.delete(userId)
        }
    })()
    provisioning.set(userId, job)
    return job
}

/**
 * Qual chave a IA deve usar para esta conta. Também deixa anotado o "hash" da
 * chave, para o medidor saber de quem é cada gasto.
 */
export async function resolveAiKey(client: SupabaseClient, profile: { id: string; email?: string | null; openai_api_key?: string | null }): Promise<{ key: string | null; mode: AiMode }> {
    try {
        const wallet = await getWallet(client, profile.id)
        if (wallet?.mode === 'credits') {
            const key = await provisionProjectKey(client, profile.id, profile.email || profile.id.slice(0, 8))
            if (key && wallet.key_hash !== hashKey(key)) {
                await client.from('ai_wallets').update({ key_hash: hashKey(key) }).eq('user_id', profile.id)
            }
            return { key, mode: 'credits' }
        }
        const own = (profile.openai_api_key || '').trim() || null
        if (own) {
            const h = hashKey(own)
            if (!wallet) await client.from('ai_wallets').upsert({ user_id: profile.id, mode: 'own_key', key_hash: h }, { onConflict: 'user_id', ignoreDuplicates: true })
            else if (wallet.key_hash !== h) await client.from('ai_wallets').update({ key_hash: h }).eq('user_id', profile.id)
        }
        return { key: own, mode: 'own_key' }
    } catch (err) {
        console.error('[AI_CREDITS] Falha ao achar a chave da IA:', err instanceof Error ? err.message : err)
        return { key: (profile.openai_api_key || '').trim() || null, mode: 'own_key' }
    }
}

/**
 * Chave para recursos fora da conversa (gerar prompt, analisar contato, testar voz,
 * follow-up). Sem saldo de créditos, não libera (aqui não tem conversa em andamento).
 */
export async function keyForFeature(client: SupabaseClient, profile: { id: string; email?: string | null; openai_api_key?: string | null }): Promise<{ key: string | null; error?: string }> {
    const { key, mode } = await resolveAiKey(client, profile)
    if (mode === 'credits') {
        const wallet = await getWallet(client, profile.id)
        if (!wallet || wallet.balance_micros <= 0) return { key: null, error: 'Seus créditos de IA acabaram. Recarregue em Créditos de IA.' }
        if (!key) return { key: null, error: 'Não consegui preparar a sua IA agora. Tente de novo em alguns minutos.' }
    }
    if (!key) return { key: null, error: 'Configure a IA primeiro: recarregue créditos ou cole a sua chave da OpenAI em Créditos de IA.' }
    return { key }
}

/* ─── Pode responder? (sem parar no meio de uma venda) ─────────────────────── */

export type GateResult = { allowed: true; grace?: boolean } | { allowed: false; reason: 'sem_credito' }

/** Regra pura: com saldo, responde; sem saldo, só termina conversa em andamento até o limite da folga. */
export function decideGate(wallet: Pick<WalletRow, 'mode' | 'balance_micros' | 'grace_used_micros'> | null, activeConversation: boolean): GateResult {
    if (!wallet || wallet.mode !== 'credits') return { allowed: true }
    if (wallet.balance_micros > 0) return { allowed: true }
    if (activeConversation && wallet.grace_used_micros < GRACE_CAP_MICROS) return { allowed: true, grace: true }
    return { allowed: false, reason: 'sem_credito' }
}

export async function creditGate(client: SupabaseClient, userId: string, contactId: string, now = new Date()): Promise<GateResult> {
    try {
        const wallet = await getWallet(client, userId)
        if (!wallet || wallet.mode !== 'credits' || wallet.balance_micros > 0) return decideGate(wallet, false)
        const since = new Date(now.getTime() - ACTIVE_CONVERSATION_MS).toISOString()
        const { data } = await client.from('messages').select('id').eq('contact_id', contactId).eq('from_me', true).gte('created_at', since).limit(1).maybeSingle()
        const result = decideGate(wallet, !!data)
        if (!result.allowed) await alertEmpty(client, userId)
        return result
    } catch (err) {
        console.error('[AI_CREDITS] Falha ao conferir o saldo (IA liberada):', err instanceof Error ? err.message : err)
        return { allowed: true }
    }
}

/* ─── Medidor: cada uso da IA vira uma linha de gasto (e desconta, se for crédito) ─── */

const keyOwners = new Map<string, { owner: { userId: string; mode: AiMode } | null; at: number }>()
const OWNER_TTL_MS = 5 * 60 * 1000
// "Chave de ninguém" vale só 1 minuto: a carteira pode ser criada logo em seguida.
const NO_OWNER_TTL_MS = 60 * 1000

async function ownerOfKey(client: SupabaseClient, apiKey: string) {
    const h = hashKey(apiKey)
    const hit = keyOwners.get(h)
    if (hit && Date.now() - hit.at < (hit.owner ? OWNER_TTL_MS : NO_OWNER_TTL_MS)) return hit.owner
    const { data } = await client.from('ai_wallets').select('user_id, mode').eq('key_hash', h).limit(1).maybeSingle()
    const owner = data ? { userId: data.user_id as string, mode: data.mode as AiMode } : null
    keyOwners.set(h, { owner, at: Date.now() })
    return owner
}

export function forgetKeyOwners() { keyOwners.clear() }

export interface UsageEntry {
    kind: 'chat' | 'tts' | 'transcricao'
    model: string | null
    inputTokens?: number
    cachedTokens?: number
    outputTokens?: number
    units?: number
    costUsd: number
}

export async function recordAiUsage(apiKey: string | null | undefined, entry: UsageEntry): Promise<void> {
    if (!apiKey || !(entry.costUsd > 0)) return
    try {
        const client = db()
        const owner = await ownerOfKey(client, apiKey)
        if (!owner) return
        const charged = owner.mode === 'credits' ? usdToCustomerMicros(entry.costUsd) : 0
        await client.from('ai_usage').insert({
            user_id: owner.userId, kind: entry.kind, model: entry.model,
            input_tokens: entry.inputTokens ?? 0, cached_tokens: entry.cachedTokens ?? 0, output_tokens: entry.outputTokens ?? 0,
            units: entry.units ?? 0, cost_usd: entry.costUsd, charged_micros: charged, mode: owner.mode,
        })
        if (charged > 0) {
            const { data } = await client.rpc('ai_wallet_debit', { p_user: owner.userId, p_micros: charged })
            const after = Array.isArray(data) ? data[0] : data
            if (after && Number(after.balance_micros) <= LOW_BALANCE_MICROS) await alertLow(client, owner.userId, Number(after.balance_micros))
        }
    } catch (err) {
        console.error('[AI_CREDITS] Falha ao registrar o uso da IA:', err instanceof Error ? err.message : err)
    }
}

/* ─── Avisos ao dono da conta ───────────────────────────────────────────────── */

async function ownerChannel(client: SupabaseClient, userId: string): Promise<AlertChannel | null> {
    const { data } = await client.from('whatsapp_instances').select('id, user_id, instance_name, provider_type, status').eq('user_id', userId).neq('provider_type', 'INSTAGRAM')
    const connected = (data || []).filter((x: any) => x.status === 'connected')
    const pick: any = connected.find((x: any) => x.provider_type !== 'META') || connected[0]
    return pick ? { id: pick.id, user_id: pick.user_id, instance_name: pick.instance_name, provider_type: pick.provider_type } : null
}

async function sendOwner(client: SupabaseClient, userId: string, title: string, text: string) {
    const { data: profile } = await client.from('profiles').select('notification_whatsapp').eq('id', userId).maybeSingle()
    const channel = await ownerChannel(client, userId)
    if (profile?.notification_whatsapp && channel) {
        await NotificationService.sendSaleNotification(channel, text, profile.notification_whatsapp, title)
    }
    await notifyUser(userId, 'sale', { title, body: text.replace(/\*/g, '').split('\n').filter(Boolean)[1] || title, url: '/dashboard/creditos', tag: 'creditos-ia' }).catch(() => 0)
}

const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL || 'https://codcontrolpro.bond').replace(/\/$/, '')

async function alertLow(client: SupabaseClient, userId: string, balanceMicros: number) {
    if (balanceMicros <= 0) return alertEmpty(client, userId)
    const { data } = await client.from('ai_wallets').update({ low_alert_at: new Date().toISOString() }).eq('user_id', userId).is('low_alert_at', null).select('user_id').maybeSingle()
    if (!data) return
    const left = conversationsFor(balanceMicros / 1_000_000, estimate(null))
    await sendOwner(client, userId, 'Créditos de IA acabando', [
        '⚠️ *Seus créditos de IA estão acabando*', '',
        `Saldo: *${formatMicros(balanceMicros)}* (dá para umas ${left} conversas).`,
        'Recarregue para a Camila continuar atendendo sem parar:', `${appUrl()}/dashboard/creditos`,
    ].join('\n'))
}

async function alertEmpty(client: SupabaseClient, userId: string) {
    const { data } = await client.from('ai_wallets').update({ empty_alert_at: new Date().toISOString() }).eq('user_id', userId).is('empty_alert_at', null).select('user_id').maybeSingle()
    if (!data) return
    await sendOwner(client, userId, 'Créditos de IA acabaram', [
        '🔴 *Seus créditos de IA acabaram*', '',
        'A Camila terminou as conversas que estavam em andamento e não vai responder conversas novas até você recarregar.',
        'As mensagens ficam no Chat ao Vivo para você responder.', '',
        `Recarregue aqui: ${appUrl()}/dashboard/creditos`,
    ].join('\n'))
}

/* ─── Conta nova: carteira e presente do teste ──────────────────────────────── */

export async function setupNewAccountWallet(client: SupabaseClient, userId: string, whatsapp: string): Promise<void> {
    try {
        const mode: AiMode = creditsAvailable() ? 'credits' : 'own_key'
        await client.from('ai_wallets').upsert({ user_id: userId, mode }, { onConflict: 'user_id', ignoreDuplicates: true })
        if (mode !== 'credits' || !whatsapp) return
        // Um presente por número de WhatsApp (o cadastro já confere o número com código).
        const { error } = await client.from('ai_wallets').update({ trial_whatsapp: whatsapp }).eq('user_id', userId).is('trial_whatsapp', null)
        if (error) { console.log(`[AI_CREDITS] Número ${whatsapp.slice(0, 4)}**** já ganhou o presente do teste.`); return }
        await client.rpc('ai_wallet_credit', {
            p_user: userId, p_micros: reaisToMicros(AI_TRIAL_BONUS_REAIS), p_kind: 'bonus_teste', p_source: 'sistema',
            p_external_id: `bonus:${whatsapp}`, p_note: 'Presente do teste grátis',
        })
    } catch (err) {
        console.error('[AI_CREDITS] Falha ao preparar a carteira da conta nova:', err instanceof Error ? err.message : err)
    }
}

/* ─── Recarga pela Kiwify ───────────────────────────────────────────────────── */

export type CreditPurchaseResult = { ok: true; creditedReais: number; balanceMicros: number | null } | { ok: false; reason: 'sem_conta' | 'erro' }

export async function creditFromPurchase(client: SupabaseClient, input: { email: string; paidReais: number; orderId: string; refund: boolean; productName?: string }): Promise<CreditPurchaseResult> {
    try {
        const { data: profile } = await client.from('profiles').select('id').eq('email', input.email).maybeSingle()
        if (!profile) return { ok: false, reason: 'sem_conta' }
        const reais = creditForPayment(input.paidReais, AI_CREDIT_PACKS.map(p => p.reais))
        const micros = reaisToMicros(reais) * (input.refund ? -1 : 1)
        const { data: balance } = await client.rpc('ai_wallet_credit', {
            p_user: profile.id, p_micros: micros, p_kind: input.refund ? 'estorno' : 'recarga', p_source: 'kiwify',
            p_external_id: input.refund ? `${input.orderId}:estorno` : input.orderId, p_note: input.productName || null,
        })
        if (!input.refund) {
            // Quem comprou crédito passa a usar os créditos (a chave dele é criada na próxima resposta da IA).
            await client.from('ai_wallets').update({ mode: 'credits' }).eq('user_id', profile.id)
            forgetKeyOwners()
        }
        return { ok: true, creditedReais: reais * (input.refund ? -1 : 1), balanceMicros: balance === null || balance === undefined ? null : Number(balance) }
    } catch (err) {
        console.error('[AI_CREDITS] Falha ao lançar a recarga:', err instanceof Error ? err.message : err)
        return { ok: false, reason: 'erro' }
    }
}

/* ─── Tela "Créditos de IA" ─────────────────────────────────────────────────── */

export async function usageHistory(client: SupabaseClient, userId: string, days: number, now = new Date()): Promise<UsageHistory> {
    const since = new Date(now.getTime() - days * 86_400_000).toISOString()
    try {
        const usage = await fetchAll<{ cost_usd: number | string; charged_micros: number | string; mode: string }>((a, b) =>
            client.from('ai_usage').select('cost_usd, charged_micros, mode').eq('user_id', userId).gte('created_at', since).order('id').range(a, b))
        // Para quem usa a própria chave, mostra quanto custaria em créditos (mesma conta).
        const spentMicros = usage.reduce((s, u) => s + (u.mode === 'credits' ? Number(u.charged_micros) : usdToCustomerMicros(Number(u.cost_usd))), 0)
        const { data: instances } = await client.from('whatsapp_instances').select('id').eq('user_id', userId)
        const ids = ((instances || []) as Array<{ id: string }>).map(i => i.id)
        const contacts = new Set<string>()
        for (const part of chunk(ids, 100)) {
            const msgs = await fetchAll<{ contact_id: string | null }>((a, b) =>
                client.from('messages').select('contact_id').in('instance_id', part).eq('from_me', true).gte('created_at', since).order('id').range(a, b))
            for (const m of msgs) if (m.contact_id) contacts.add(m.contact_id)
        }
        return { spentMicros, conversations: contacts.size, days }
    } catch (err) {
        // Sem histórico a tela usa a estimativa padrão; nunca deixa a página de créditos cair.
        console.error('[AI_CREDITS] Falha ao somar o uso da IA:', err instanceof Error ? err.message : err)
        return { spentMicros: 0, conversations: 0, days }
    }
}

export interface CreditsOverview {
    mode: AiMode
    creditsAvailable: boolean
    balanceMicros: number
    hasOwnKey: boolean
    trialBonusReais: number
    trialGranted: boolean
    estimate: Estimate
    last14: UsageHistory
    packs: Array<{ reais: number; checkoutUrl: string; conversations: number; duration: string }>
    examples: Array<{ perDay: number; duration: string }>
    transactions: Array<{ kind: string; amount_micros: number; created_at: string; note: string | null }>
}

export async function creditsOverview(client: SupabaseClient, userId: string): Promise<CreditsOverview> {
    const [wallet, profileRes, last14, txRes] = await Promise.all([
        getWallet(client, userId),
        client.from('profiles').select('openai_api_key').eq('id', userId).maybeSingle(),
        usageHistory(client, userId, 14),
        client.from('ai_credit_transactions').select('kind, amount_micros, created_at, note').eq('user_id', userId).order('created_at', { ascending: false }).limit(10),
    ])
    const est = estimate(last14)
    const perDay = est.conversationsPerDay
    return {
        mode: wallet?.mode ?? 'own_key',
        creditsAvailable: creditsAvailable(),
        balanceMicros: Number(wallet?.balance_micros ?? 0),
        hasOwnKey: !!(profileRes.data?.openai_api_key || '').trim(),
        trialBonusReais: AI_TRIAL_BONUS_REAIS,
        trialGranted: !!wallet?.trial_whatsapp,
        estimate: est,
        last14,
        packs: AI_CREDIT_PACKS.map(p => ({
            reais: p.reais, checkoutUrl: p.checkoutUrl,
            conversations: conversationsFor(p.reais, est),
            duration: perDay ? durationLabel(p.reais, est, perDay) : '',
        })),
        examples: [5, 10, 30].map(n => ({ perDay: n, duration: durationLabel(AI_CREDIT_PACKS[0]?.reais ?? 30, est, n) })),
        transactions: ((txRes.data || []) as any[]).map(t => ({ ...t, amount_micros: Number(t.amount_micros) })),
    }
}

/** Troca o jeito de usar a IA. Para "própria chave", grava a chave do cliente. */
export async function setAiMode(client: SupabaseClient, userId: string, mode: AiMode, ownKey?: string): Promise<{ ok: boolean; error?: string }> {
    if (mode === 'credits' && !creditsAvailable()) return { ok: false, error: 'Os créditos de IA ainda não foram ativados no sistema.' }
    if (mode === 'own_key') {
        const key = (ownKey || '').trim()
        if (key) {
            if (!/^sk-[A-Za-z0-9_\-]{20,}$/.test(key)) return { ok: false, error: 'Essa chave não parece uma chave da OpenAI (começa com "sk-").' }
            await client.from('profiles').update({ openai_api_key: key }).eq('id', userId)
        } else {
            const { data } = await client.from('profiles').select('openai_api_key').eq('id', userId).maybeSingle()
            if (!(data?.openai_api_key || '').trim()) return { ok: false, error: 'Cole a sua chave da OpenAI para usar esta opção.' }
        }
    }
    await client.from('ai_wallets').upsert({ user_id: userId, mode, updated_at: new Date().toISOString() }, { onConflict: 'user_id' })
    forgetKeyOwners()
    return { ok: true }
}
