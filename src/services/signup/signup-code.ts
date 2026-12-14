import type { SupabaseClient } from '@supabase/supabase-js'
import { evolutionApi } from '@/lib/evolution'
import { toEvolutionNumber } from '@/services/whatsapp/rules'

/**
 * Código de cadastro do CodControl.
 * Sai pelo número de suporte do CodControl (Evolution do administrador),
 * como mensagem de texto normal (grátis). Nunca usa o número oficial (Meta)
 * de nenhuma conta, para o código não sair pelo número de vendas de ninguém.
 */

export interface SupportInstance {
    instance_name: string
}

/** Número de suporte: o número da Evolution conectado mais antigo de um administrador. */
export async function supportInstance(db: SupabaseClient): Promise<SupportInstance | null> {
    try {
        const { data: admins } = await db.from('profiles').select('id').eq('is_admin', true)
        const ids = (admins || []).map((a: { id: string }) => a.id)
        if (!ids.length) return null
        const { data } = await db
            .from('whatsapp_instances')
            .select('instance_name')
            .in('user_id', ids)
            .eq('provider_type', 'EVOLUTION')
            .eq('status', 'connected')
            .order('created_at', { ascending: true })
            .limit(1)
            .maybeSingle()
        return data?.instance_name ? { instance_name: data.instance_name } : null
    } catch {
        return null
    }
}

/**
 * WhatsApp digitado no cadastro, sempre do mesmo jeito: só dígitos, com 55, e
 * celular com o 9 (55 + DDD + 9 + 8 dígitos). Assim "98 9999-1234" e
 * "98 99999-1234" viram o mesmo número, e cada WhatsApp ganha o teste uma vez só.
 * Fixo (começa com 2 a 5) fica como está.
 */
export function signupWhatsApp(raw: string): string {
    let digits = String(raw ?? '').replace(/\D/g, '').replace(/^0+/, '')
    if (digits.length === 10 || digits.length === 11 || !digits.startsWith('55')) digits = `55${digits}`
    if (digits.length === 12 && /[6-9]/.test(digits[4])) digits = `${digits.slice(0, 4)}9${digits.slice(4)}`
    return digits
}

export function signupCodeText(code: string, name?: string | null): string {
    const first = (name || '').trim().split(/\s+/)[0]
    return [
        first ? `Olá, ${first}! 👋` : 'Olá! 👋',
        '',
        `Seu código do *CodControl* é: *${code}*`,
        '',
        'Ele vale por 10 minutos. Não passe este código para ninguém.',
    ].join('\n')
}

export type SendCodeResult = { ok: true } | { ok: false; error: string; status: number }

export async function sendSignupCode(
    db: SupabaseClient,
    phone: string,
    code: string,
    name?: string | null,
): Promise<SendCodeResult> {
    const support = await supportInstance(db)
    if (!support) {
        console.error('[SIGNUP_CODE] Nenhum número de suporte (Evolution do administrador) conectado.')
        return { ok: false, status: 503, error: 'O envio do código está fora do ar agora. Tente de novo em alguns minutos.' }
    }
    try {
        const res = await evolutionApi.sendTextMessage(support.instance_name, toEvolutionNumber(phone), signupCodeText(code, name))
        if (res?.key?.id) return { ok: true }
        console.error('[SIGNUP_CODE] A Evolution não confirmou o envio.')
    } catch (err) {
        console.error('[SIGNUP_CODE] Erro ao enviar pela Evolution:', err instanceof Error ? err.message : err)
    }
    return { ok: false, status: 502, error: 'Não consegui mandar o código para esse WhatsApp. Confira o número e tente de novo.' }
}

export function signupWelcomeText(): string {
    return [
        '✅ *CodControl AI CRM*',
        '',
        'Seu acesso de 7 dias foi ativado com sucesso!',
        '',
        'Acesse agora o seu painel e comece a usar.',
        'Em caso de dúvidas, nossa equipe está aqui para te ajudar. 🚀',
    ].join('\n')
}

/**
 * Boas-vindas depois que a conta é criada. Sai pelo número de suporte, como o código.
 * Não é essencial: nunca lança erro e nunca impede a criação da conta.
 */
export async function sendSignupWelcome(db: SupabaseClient, phone: string): Promise<boolean> {
    try {
        const support = await supportInstance(db)
        if (!support) {
            console.warn('[SIGNUP_WELCOME] Sem número de suporte conectado; boas-vindas não enviada.')
            return false
        }
        const res = await evolutionApi.sendTextMessage(support.instance_name, toEvolutionNumber(phone), signupWelcomeText())
        return !!res?.key?.id
    } catch (err) {
        console.warn('[SIGNUP_WELCOME] Boas-vindas não saiu:', err instanceof Error ? err.message : err)
        return false
    }
}
