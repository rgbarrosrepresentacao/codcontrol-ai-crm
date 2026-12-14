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
