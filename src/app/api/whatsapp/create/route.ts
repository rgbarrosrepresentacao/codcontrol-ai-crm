export const dynamic = 'force-dynamic'
import { NextRequest, NextResponse } from 'next/server'
import { COMPLETE_PLAN } from '@/lib/offers'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { evolutionApi } from '@/lib/evolution'
import { generateInstanceName } from '@/lib/utils'
import { MEMBER_STATUS } from '@/services/team/team'

const WEBHOOK_URL = process.env.APP_URL || 'https://codcontrolpro.bond/api/whatsapp/webhook'

export async function POST(req: NextRequest) {
    try {
        const supabase = await createSupabaseServerClient()
        const { data: { user }, error: authError } = await supabase.auth.getUser()
        if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

        const { displayName } = await req.json()
        if (!displayName) return NextResponse.json({ error: 'Display name required' }, { status: 400 })

        // Check plan limits
        const { data: profile } = await supabase
            .from('profiles')
            .select('*, plans(max_whatsapp)')
            .eq('id', user.id)
            .single()

        if ((profile as { stripe_subscription_status?: string } | null)?.stripe_subscription_status === MEMBER_STATUS) {
            return NextResponse.json({ error: 'Só o dono da conta conecta números de WhatsApp.' }, { status: 403 })
        }

        const maxWhatsapp = (profile as any)?.is_admin ? Number.POSITIVE_INFINITY : ((profile as any)?.plans?.max_whatsapp || COMPLETE_PLAN.maxWhatsapp)
        const { count: existingCount } = await supabase
            .from('whatsapp_instances')
            .select('id', { count: 'exact' })
            .eq('user_id', user.id)
            .neq('provider_type', 'INSTAGRAM') // o Direct não conta como número de WhatsApp

        if (existingCount !== null && existingCount >= maxWhatsapp) {
            return NextResponse.json({ error: `Seu plano permite até ${maxWhatsapp} números de WhatsApp. Apague um número antes de conectar outro.` }, { status: 403 })
        }

        const instanceName = generateInstanceName(user.id)

        // Create instance on Evolution API
        let qrCode: string | undefined
        try {
            const evoResult = await evolutionApi.createInstance(instanceName)
            qrCode = evoResult?.qrcode?.base64 || evoResult?.base64
        } catch (evoErr: any) {
            console.error('Evolution API error:', evoErr)
        }

        // Save to database
        const { data: instance, error: dbError } = await supabase
            .from('whatsapp_instances')
            .insert({
                user_id: user.id,
                instance_name: instanceName,
                display_name: displayName,
                status: 'qr_code',
            })
            .select()
            .single()

        if (dbError) throw dbError

        // Configure webhook asynchronously
        try {
            await evolutionApi.setWebhook(instanceName, WEBHOOK_URL)
            await supabase.from('whatsapp_instances').update({ webhook_configured: true }).eq('id', instance.id)
        } catch (webhookErr) {
            console.error('Webhook setup error:', webhookErr)
        }

        return NextResponse.json({
            instanceName,
            instanceId: instance.id,
            qrCode,
        })
    } catch (error: any) {
        console.error('Create instance error:', error)
        return NextResponse.json({ error: error.message || 'Internal server error' }, { status: 500 })
    }
}
