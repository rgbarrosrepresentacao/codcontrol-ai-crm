/** Cron (a cada minuto): publica os posts agendados no Instagram e renova os acessos perto de vencer. */
import { NextRequest, NextResponse } from 'next/server'
import { getSupabaseAdmin } from '@/lib/supabase-admin'
import { runSocialPublisher } from '@/services/social/publisher'

export const dynamic = 'force-dynamic'
export const maxDuration = 300
export const revalidate = 0

export async function GET(req: NextRequest) {
    const cronSecret = process.env.CRON_SECRET
    if (!cronSecret) return NextResponse.json({ success: false, error: 'CRON_SECRET is not configured' }, { status: 503 })
    if (req.headers.get('authorization') !== `Bearer ${cronSecret}`) {
        return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 })
    }
    try {
        const result = await runSocialPublisher(getSupabaseAdmin())
        return NextResponse.json({ success: true, ...result })
    } catch (err) {
        console.error('[SOCIAL] Falha no cron:', err instanceof Error ? err.message : err)
        return NextResponse.json({ success: false }, { status: 500 })
    }
}
