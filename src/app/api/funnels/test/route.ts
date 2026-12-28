export const dynamic = 'force-dynamic'
export const maxDuration = 300

import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { getSupabaseAdmin } from '@/lib/supabase-admin'
import { GuardService } from '@/services/whatsapp/guard'
import { FunnelService } from '@/services/whatsapp/funnels'

/** Um teste por minuto por conta. */
const lastTest = new Map<string, number>()

/**
 * Manda o funil salvo para o WhatsApp pessoal do próprio dono (o número dos alertas de venda).
 * Nunca aceita outro número.
 */
export async function POST(req: NextRequest) {
    const supabase = await createSupabaseServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })

    const fail = (error: string, code?: string, status = 400) => NextResponse.json({ error, code }, { status })
    try {
        const { funnelId } = await req.json().catch(() => ({}))
        const admin = getSupabaseAdmin()
        const { data: profile } = await admin.from('profiles')
            .select('id, is_admin, stripe_subscription_status, trial_ends_at, openai_api_key, notification_whatsapp')
            .eq('id', user.id).single()
        if (!profile || !GuardService.checkAccess(profile).hasAccess) return fail('Sua assinatura não está ativa.', undefined, 403)

        const digits = String(profile.notification_whatsapp || '').replace(/\D/g, '')
        if (digits.length < 10) return fail('Cadastre o seu WhatsApp em Configurações para receber o teste.', 'sem_numero')
        const phone = digits.length <= 11 ? `55${digits}` : digits

        const { data: funnel } = await admin.from('funnels').select('id, instance_id').eq('id', String(funnelId || '')).eq('user_id', user.id).maybeSingle()
        if (!funnel) return fail('Funil não encontrado.', undefined, 404)

        const { data: instances } = await admin.from('whatsapp_instances')
            .select('id, provider_type').eq('user_id', user.id).eq('status', 'connected').neq('provider_type', 'INSTAGRAM')
        const instance = funnel.instance_id
            ? instances?.find(i => i.id === funnel.instance_id)
            : instances?.find(i => i.provider_type !== 'META') ?? instances?.[0]
        if (!instance) return fail(funnel.instance_id ? 'O número escolhido para este funil está desconectado.' : 'Conecte um número de WhatsApp para testar.', 'sem_instancia')

        const wait = 60_000 - (Date.now() - (lastTest.get(user.id) || 0))
        if (wait > 0) return fail(`Espere ${Math.ceil(wait / 1000)} segundos para testar de novo.`, undefined, 429)
        lastTest.set(user.id, Date.now())

        const { sent, failed } = await FunnelService.sendTest(funnel.id, instance.id, `${phone}@s.whatsapp.net`)
        return NextResponse.json({ sent, failed, official: instance.provider_type === 'META' })
    } catch (err) {
        console.error('[FUNNEL_TEST] Erro:', err instanceof Error ? err.message : err)
        return fail('Não consegui enviar o teste agora.', undefined, 500)
    }
}
