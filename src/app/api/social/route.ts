import { NextResponse } from 'next/server'
import { currentUser } from './_auth'
import { getSupabaseAdmin } from '@/lib/supabase-admin'
import { instagramConfig } from '@/services/social/instagram'

export const dynamic = 'force-dynamic'

/** Contas conectadas (sem token) e posts da conta. */
export async function GET() {
    const user = await currentUser()
    if (!user) return NextResponse.json({ error: 'Faça login de novo.' }, { status: 401 })
    const db = getSupabaseAdmin()
    const [accounts, posts] = await Promise.all([
        db.from('social_accounts').select('id, platform, username, picture_url, status, last_error, token_expires_at').eq('user_id', user.id).neq('status', 'desconectado').order('created_at'),
        db.from('social_posts').select('id, account_id, media_type, media_urls, caption, scheduled_at, status, permalink, error, published_at, created_at')
            .eq('user_id', user.id).order('scheduled_at', { ascending: false }).limit(200),
    ])
    return NextResponse.json({ ready: instagramConfig().ready, accounts: accounts.data || [], posts: posts.data || [] })
}
