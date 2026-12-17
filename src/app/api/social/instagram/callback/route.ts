import { NextRequest, NextResponse } from 'next/server'
import { currentUser } from '../../_auth'
import { getSupabaseAdmin } from '@/lib/supabase-admin'
import { encrypt } from '@/lib/crypto'
import { exchangeCode, siteOrigin } from '@/services/social/instagram'

export const dynamic = 'force-dynamic'

const back = (req: NextRequest, q: string) => {
    const res = NextResponse.redirect(new URL(`/dashboard/redes-sociais?${q}`, siteOrigin()))
    res.cookies.set('ig_oauth_state', '', { maxAge: 0, path: '/api/social/instagram' })
    return res
}

/** Volta do login do Instagram: guarda a conta com o token criptografado. */
export async function GET(req: NextRequest) {
    const user = await currentUser()
    if (!user) return NextResponse.redirect(new URL('/login', siteOrigin()))
    const url = req.nextUrl
    if (url.searchParams.get('error')) return back(req, 'erro=cancelado')

    const state = url.searchParams.get('state') || ''
    const cookie = req.cookies.get('ig_oauth_state')?.value || ''
    if (!state || cookie !== `${state}.${user.id}`) return back(req, 'erro=sessao')

    const code = (url.searchParams.get('code') || '').replace(/#_$/, '')
    if (!code) return back(req, 'erro=cancelado')

    try {
        const ig = await exchangeCode(code)
        const db = getSupabaseAdmin()
        const now = new Date().toISOString()
        const { error } = await db.from('social_accounts').upsert({
            user_id: user.id, platform: 'instagram', external_id: ig.igUserId, username: ig.username, picture_url: ig.picture,
            access_token_enc: encrypt(ig.token), token_expires_at: ig.expiresAt, token_refreshed_at: now,
            status: 'conectado', last_error: null, updated_at: now,
        }, { onConflict: 'user_id,platform,external_id' })
        if (error) throw new Error(error.message)
        console.log(`[SOCIAL] Instagram conectado (conta ${user.id}).`)
        return back(req, 'conectado=1')
    } catch (err) {
        console.error('[SOCIAL] Falha ao conectar o Instagram:', err instanceof Error ? err.message.slice(0, 200) : err)
        return back(req, 'erro=conexao')
    }
}
