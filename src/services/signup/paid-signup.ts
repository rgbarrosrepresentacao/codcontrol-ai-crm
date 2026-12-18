/**
 * Quem pagou a assinatura na Kiwify SEM ter conta no CodControl.
 *
 * O webhook cria a conta com uma senha aleatória; aqui a pessoa fica sabendo como entrar:
 *  - e-mail "Crie sua nova senha" (o mesmo da troca de senha, com a cara da CodControl);
 *  - WhatsApp pelo número de suporte com o passo a passo;
 *  - aviso para o dono, dizendo se ela já tinha conta de teste com OUTRO e-mail
 *    (pagou com e-mail diferente do cadastro).
 *
 * Nada aqui lança erro: falha de aviso nunca derruba o webhook.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { evolutionApi } from '@/lib/evolution'
import { toEvolutionNumber } from '@/services/whatsapp/rules'
import { supportInstance, signupWhatsApp } from './signup-code'
import { sendToAdmin } from './source-code-sale'

export interface PaidBuyer { email: string; name?: string | null; phone?: string | null }

export interface PaidWelcomeResult { emailSent: boolean; whatsappSent: boolean; otherAccountEmail: string | null; ownerAlerted: boolean }

function appOrigin(env: Record<string, string | undefined> = process.env): string {
    try { return new URL(env.NEXT_PUBLIC_APP_URL || '').origin } catch { return 'https://codcontrolpro.bond' }
}

const firstName = (name?: string | null) => (name || '').trim().split(/\s+/)[0] || ''

export function paidAccessText(buyer: PaidBuyer, origin = appOrigin()): string {
    const first = firstName(buyer.name)
    return [
        first ? `Olá, ${first}! 🎉` : 'Olá! 🎉',
        '',
        'Seu pagamento da *CodControl* foi aprovado e sua conta já está pronta.',
        '',
        `Para entrar, crie a sua senha pelo link que mandamos para o e-mail *${buyer.email}* (olhe também o spam).`,
        '',
        `Se o e-mail não chegar, entre em ${origin}/forgot-password e coloque esse mesmo e-mail.`,
        '',
        'Qualquer dúvida, é só responder aqui. 🚀',
    ].join('\n')
}

export function paidOwnerAlertText(buyer: PaidBuyer, r: Omit<PaidWelcomeResult, 'ownerAlerted'>): string {
    const lines = [
        '💰 *Nova assinatura paga* (a pessoa ainda não tinha conta com esse e-mail)',
        '',
        `👤 ${buyer.name || 'Não informado'}`,
        `📧 ${buyer.email}`,
        `📱 ${buyer.phone || '—'}`,
        '',
        `E-mail para criar a senha: ${r.emailSent ? 'enviado ✅' : 'NÃO saiu ❌'}`,
        `WhatsApp com o passo a passo: ${r.whatsappSent ? 'enviado ✅' : 'NÃO saiu ❌'}`,
    ]
    if (r.otherAccountEmail) {
        lines.push('', `⚠️ Esse WhatsApp já tem conta de teste com outro e-mail: ${r.otherAccountEmail}. Ela pagou com e-mail diferente: veja com ela qual conta quer usar.`)
    }
    if (!r.emailSent && !r.whatsappSent) lines.push('', 'Fale com ela para passar o acesso.')
    return lines.join('\n')
}

/** Procura conta de teste com o mesmo WhatsApp e outro e-mail. */
async function otherAccountWithPhone(db: SupabaseClient, phone: string, email: string): Promise<string | null> {
    try {
        const { data } = await db.from('profiles').select('email').eq('whatsapp', signupWhatsApp(phone)).neq('email', email).limit(1).maybeSingle()
        return (data as { email?: string } | null)?.email || null
    } catch {
        return null
    }
}

export async function welcomePaidBuyer(db: SupabaseClient, buyer: PaidBuyer): Promise<PaidWelcomeResult> {
    const origin = appOrigin()
    const phone = (buyer.phone || '').replace(/\D/g, '')

    let emailSent = false
    try {
        const { error } = await db.auth.resetPasswordForEmail(buyer.email, { redirectTo: `${origin}/reset-password` })
        emailSent = !error
        if (error) console.error('[PAID_SIGNUP] E-mail para criar senha não saiu:', error.message)
    } catch (err) {
        console.error('[PAID_SIGNUP] E-mail para criar senha falhou:', err instanceof Error ? err.message : err)
    }

    let whatsappSent = false
    if (phone.length >= 10) {
        try {
            const support = await supportInstance(db)
            if (support) {
                const res = await evolutionApi.sendTextMessage(support.instance_name, toEvolutionNumber(signupWhatsApp(phone)), paidAccessText(buyer, origin))
                whatsappSent = !!res?.key?.id
            } else {
                console.warn('[PAID_SIGNUP] Sem número de suporte conectado; WhatsApp de acesso não enviado.')
            }
        } catch (err) {
            console.warn('[PAID_SIGNUP] WhatsApp de acesso não saiu:', err instanceof Error ? err.message : err)
        }
    }

    const otherAccountEmail = phone.length >= 10 ? await otherAccountWithPhone(db, phone, buyer.email) : null
    const partial = { emailSent, whatsappSent, otherAccountEmail }
    const ownerAlerted = await sendToAdmin(db, paidOwnerAlertText(buyer, partial))
    return { ...partial, ownerAlerted }
}
