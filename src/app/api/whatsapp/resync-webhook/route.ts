export const dynamic = 'force-dynamic'
/**
 * POST /api/whatsapp/resync-webhook
 * Reaplica a configuração de webhook (com o segredo atual) nas instâncias Evolution
 * do usuário logado. Usado depois de definir EVOLUTION_WEBHOOK_SECRET (P0.2).
 */
import { NextResponse } from 'next/server'
import { getSupabaseAdmin } from '@/lib/supabase-admin'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { evolutionApi } from '@/lib/evolution'

const WEBHOOK_URL = process.env.APP_URL || 'https://codcontrolpro.bond/api/whatsapp/webhook'

export async function POST() {
    try {
        const supabase = await createSupabaseServerClient()
        const { data: { user } } = await supabase.auth.getUser()
        if (!user) return NextResponse.json({ error: 'Não autenticado' }, { status: 401 })

        const admin = getSupabaseAdmin()
        const { data: instances, error } = await admin
            .from('whatsapp_instances')
            .select('id, instance_name, provider_type')
            .eq('user_id', user.id)
            .neq('provider_type', 'INSTAGRAM')

        if (error) return NextResponse.json({ error: error.message }, { status: 500 })

        const results: { instance: string; ok: boolean; error?: string }[] = []
        for (const inst of (instances || []).filter(i => i.provider_type !== 'META')) {
            try {
                await evolutionApi.setWebhook(inst.instance_name, WEBHOOK_URL)
                await admin.from('whatsapp_instances').update({ webhook_configured: true }).eq('id', inst.id)
                results.push({ instance: inst.instance_name, ok: true })
            } catch (e: any) {
                results.push({ instance: inst.instance_name, ok: false, error: e.message })
            }
        }

        return NextResponse.json({
            success: results.every(r => r.ok),
            secured: !!process.env.EVOLUTION_WEBHOOK_SECRET,
            results,
        })
    } catch (e: any) {
        return NextResponse.json({ error: e.message }, { status: 500 })
    }
}
