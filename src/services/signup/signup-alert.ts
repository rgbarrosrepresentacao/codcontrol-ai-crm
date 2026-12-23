/**
 * Avisa o dono do CodControl de cada conta nova: WhatsApp de avisos do administrador
 * (pelo número de suporte) e aviso no aplicativo. Nunca lança erro.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { notifyUser } from '@/services/push/push'
import type { PushPayload } from '@/services/push/push-content'
import { sendToAdmin } from './source-code-sale'

export interface NewAccount { userId: string; name?: string | null; email: string; whatsapp: string }

export function newSignupText(a: NewAccount): string {
    return [
        '🆕 *Novo cadastro no CodControl!*',
        '',
        `👤 ${a.name?.trim() || 'Não informado'}`,
        `📧 ${a.email}`,
        `📱 ${a.whatsapp}`,
        '',
        'Entrou no teste grátis de 7 dias.',
    ].join('\n')
}

export async function alertNewSignup(db: SupabaseClient, account: NewAccount): Promise<void> {
    await pushToAdmin(db, {
        title: '🆕 Novo cadastro!',
        body: `${account.name?.trim() || account.email} começou o teste grátis.`,
        url: '/dashboard/admin',
        tag: `signup-${account.userId}`,
    })
    await sendToAdmin(db, newSignupText(account))
}

export function paidText(a: Omit<NewAccount, 'whatsapp'> & { whatsapp?: string | null }): string {
    return [
        '💰 *Alguém pagou a assinatura do CodControl!*',
        '',
        `👤 ${a.name?.trim() || 'Não informado'}`,
        `📧 ${a.email}`,
        `📱 ${a.whatsapp || '—'}`,
        '',
        'A conta já está ativa.',
    ].join('\n')
}

/** Quem já tinha conta (teste ou vencida) e acabou de pagar. */
export async function alertPaidAccount(db: SupabaseClient, account: Omit<NewAccount, 'whatsapp'> & { whatsapp?: string | null }): Promise<void> {
    await pushToAdmin(db, {
        title: '💰 Novo cliente pagante!',
        body: `${account.name?.trim() || account.email} pagou a assinatura.`,
        url: '/dashboard/admin',
        tag: `paid-${account.userId}`,
    })
    await sendToAdmin(db, paidText(account))
}

async function pushToAdmin(db: SupabaseClient, payload: PushPayload): Promise<void> {
    try {
        const { data: admin } = await db.from('profiles').select('id').eq('is_admin', true)
            .not('notification_whatsapp', 'is', null).limit(1).maybeSingle()
        if (admin?.id) await notifyUser(admin.id, 'alert', payload)
    } catch (err) {
        console.warn('[SIGNUP_ALERT] Aviso no aplicativo não saiu:', err instanceof Error ? err.message : err)
    }
}
