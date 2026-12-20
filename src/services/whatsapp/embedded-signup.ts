/**
 * Conexão fácil da API Oficial ("Cadastro Incorporado" da Meta / Embedded Signup).
 * O cliente clica em "Conectar com o Facebook", escolhe a empresa e o número e confirma.
 * A Meta devolve um código; aqui o servidor troca por um token da empresa do cliente,
 * liga o nosso aplicativo à conta do WhatsApp dele e registra o número.
 * O cliente não cria aplicativo nem copia código nenhum.
 *
 * Variáveis (só no servidor):
 *   META_APP_ID            id do aplicativo do CodControl na Meta
 *   META_APP_SECRET        chave secreta desse aplicativo (assina os avisos da Meta)
 *   META_ES_CONFIG_ID      id da configuração do Cadastro Incorporado (Login do Facebook para Empresas)
 *   META_WEBHOOK_VERIFY_TOKEN  código de verificação do webhook do aplicativo
 * Sem META_APP_ID, META_APP_SECRET e META_ES_CONFIG_ID o botão não aparece e o jeito antigo continua.
 */
import { GRAPH_API_BASE, GRAPH_API_VERSION } from '@/lib/meta-graph'

export interface EmbeddedSignupSettings { appId: string; configId: string; graphVersion: string }

export function embeddedSignupSettings(env: Record<string, string | undefined> = process.env): EmbeddedSignupSettings | null {
    const appId = (env.META_APP_ID || '').trim()
    const configId = (env.META_ES_CONFIG_ID || '').trim()
    const secret = (env.META_APP_SECRET || '').trim()
    if (!appId || !configId || !secret) return null
    return { appId, configId, graphVersion: GRAPH_API_VERSION }
}

/** Ids que a janela da Meta manda de volta (só números). */
export function cleanMetaId(v: unknown): string | null {
    const s = String(v ?? '').trim()
    return /^\d{5,25}$/.test(s) ? s : null
}

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>

async function graph<T = Record<string, unknown>>(fetchFn: FetchLike, path: string, init: RequestInit & { token?: string } = {}): Promise<T> {
    const { token, headers, ...rest } = init
    const res = await fetchFn(`${GRAPH_API_BASE}${path}`, {
        ...rest,
        headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(rest.body ? { 'Content-Type': 'application/json' } : {}), ...(headers || {}) },
    })
    let data: Record<string, unknown> = {}
    try { data = await res.json() } catch { /* sem corpo */ }
    if (!res.ok || data.error) {
        const err = (data.error || {}) as { message?: string; code?: number }
        throw new MetaStepError(err.message || `erro ${res.status}`, err.code ?? null)
    }
    return data as T
}

export class MetaStepError extends Error {
    constructor(message: string, public code: number | null) { super(message) }
}

/** Troca o código (vale 5 minutos) pelo token da empresa do cliente. */
export async function exchangeCode(code: string, appId: string, appSecret: string, fetchFn: FetchLike = fetch): Promise<string> {
    const q = new URLSearchParams({ client_id: appId, client_secret: appSecret, code })
    const data = await graph<{ access_token?: string }>(fetchFn, `/oauth/access_token?${q.toString()}`)
    if (!data.access_token) throw new MetaStepError('a Meta não devolveu o token', null)
    return data.access_token
}

/** Liga o aplicativo do CodControl à conta do WhatsApp do cliente (para receber as mensagens). */
export async function subscribeApp(wabaId: string, token: string, fetchFn: FetchLike = fetch): Promise<void> {
    await graph(fetchFn, `/${wabaId}/subscribed_apps`, { method: 'POST', token })
}

/** Registra o número na API Oficial com um PIN de 6 dígitos (confirmação em duas etapas). */
export async function registerNumber(phoneNumberId: string, pin: string, token: string, fetchFn: FetchLike = fetch): Promise<void> {
    await graph(fetchFn, `/${phoneNumberId}/register`, { method: 'POST', token, body: JSON.stringify({ messaging_product: 'whatsapp', pin }) })
}

/** Coexistência (mesmo número no app WhatsApp Business): pede contatos e histórico (uma vez, até 24h). */
export async function requestCoexistenceSync(phoneNumberId: string, token: string, fetchFn: FetchLike = fetch): Promise<string[]> {
    const failed: string[] = []
    for (const sync_type of ['smb_app_state_sync', 'history']) {
        try {
            await graph(fetchFn, `/${phoneNumberId}/smb_app_data`, { method: 'POST', token, body: JSON.stringify({ messaging_product: 'whatsapp', sync_type }) })
        } catch (e) {
            failed.push(`${sync_type}: ${e instanceof Error ? e.message : e}`)
        }
    }
    return failed
}

export interface PhoneInfo { display_phone_number: string | null; verified_name: string | null }

export async function phoneInfo(phoneNumberId: string, token: string, fetchFn: FetchLike = fetch): Promise<PhoneInfo> {
    try {
        const d = await graph<{ display_phone_number?: string; verified_name?: string }>(fetchFn, `/${phoneNumberId}?fields=display_phone_number,verified_name`, { token })
        return { display_phone_number: d.display_phone_number || null, verified_name: d.verified_name || null }
    } catch {
        return { display_phone_number: null, verified_name: null }
    }
}

/** PIN aleatório de 6 dígitos. */
export function randomPin(rand: () => number = Math.random): string {
    return Array.from({ length: 6 }, () => Math.floor(rand() * 10)).join('')
}

/** Só os dígitos do número, para guardar como o resto do sistema guarda. */
export function digitsOnly(phone: string | null): string | null {
    const d = (phone || '').replace(/\D/g, '')
    return d || null
}

/** Mensagem simples para o cliente quando um passo da Meta falha. */
export function friendlyMetaError(step: 'token' | 'assinar' | 'registrar', err: unknown): string {
    const msg = err instanceof Error ? err.message : String(err)
    if (step === 'token') return 'A conexão com o Facebook expirou ou foi cancelada. Clique em "Conectar" de novo.'
    if (step === 'registrar' && /pin|two.?step|verification/i.test(msg)) {
        return 'Esse número já tem uma senha de confirmação em duas etapas. Desligue a confirmação em duas etapas no Gerenciador do WhatsApp da Meta e conecte de novo.'
    }
    if (step === 'registrar') return `A Meta não deixou ativar o número agora (${msg.slice(0, 120)}). Tente de novo em alguns minutos.`
    return `Não consegui ligar o CodControl à sua conta do WhatsApp (${msg.slice(0, 120)}). Tente de novo.`
}
