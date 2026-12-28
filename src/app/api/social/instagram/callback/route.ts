import { NextRequest, NextResponse } from 'next/server'
import { currentUser } from '../../_auth'
import { getSupabaseAdmin } from '@/lib/supabase-admin'
import { encrypt } from '@/lib/crypto'
import { DIRECT_SCOPE, exchangeCode, siteOrigin } from '@/services/social/instagram'
import { connectDirect } from '@/services/social/direct-account'
import { directAllowed } from '@/services/social/direct-access'

export const dynamic = 'force-dynamic'

const back = (req: NextRequest, q: string, screen = 'redes-sociais') => {
    const res = NextResponse.redirect(new URL(`/dashboard/${screen}?${q}`, siteOrigin()))
    res.cookies.set('ig_oauth_state', '', { maxAge: 0, path: '/api/social/instagram' })
    return res
}

/** Volta do login do Instagram: guarda a conta com o token criptografado. */
export async function GET(req: NextRequest) {
    const user = await currentUser()
    if (!user) return NextResponse.redirect(new URL('/login', siteOrigin()))
    const url = req.nextUrl
    // Quem saiu do menu Direct volta para ele.
    const screen = req.cookies.get('ig_oauth_state')?.value.endsWith('.direct') ? 'direct' : 'redes-sociais'
    if (url.searchParams.get('error')) return back(req, 'erro=cancelado', screen)

    const state = url.searchParams.get('state') || ''
    const cookie = req.cookies.get('ig_oauth_state')?.value || ''
    const wantsDirect = cookie === `${state}.${user.id}.direct`
    if (!state || (cookie !== `${state}.${user.id}` && !wantsDirect)) return back(req, 'erro=sessao', screen)

    const code = (url.searchParams.get('code') || '').replace(/#_$/, '')
    if (!code) return back(req, 'erro=cancelado', screen)

    try {
        const ig = await exchangeCode(code)
        const db = getSupabaseAdmin()
        const now = new Date().toISOString()
        const { data: account, error } = await db.from('social_accounts').upsert({
            user_id: user.id, platform: 'instagram', external_id: ig.igUserId, username: ig.username, picture_url: ig.picture,
            access_token_enc: encrypt(ig.token), token_expires_at: ig.expiresAt, token_refreshed_at: now,
            status: 'conectado', last_error: null, updated_at: now,
        }, { onConflict: 'user_id,platform,external_id' }).select('id').single()
        if (error || !account) throw new Error(error?.message || 'conta não gravada')
        console.log(`[SOCIAL] Instagram conectado (conta ${user.id}).`)

        if (!wantsDirect || !(await directAllowed(db, user.id)).allowed) return back(req, 'conectado=1', screen)
        // A pessoa pode desmarcar "mensagens" na tela do Instagram.
        if (ig.permissions.length && !ig.permissions.includes(DIRECT_SCOPE)) return back(req, 'erro=direct_permissao', screen)
        try {
            const result = await connectDirect(db, user.id, { id: account.id, igUserId: ig.igUserId, username: ig.username }, ig.token)
            if (!result.ok) return back(req, 'erro=direct_outra', screen)
        } catch (err) {
            console.error('[SOCIAL] Falha ao ligar o Direct:', err instanceof Error ? err.message.slice(0, 200) : err)
            return back(req, 'erro=direct', screen)
        }
        console.log(`[SOCIAL] Direct ligado (conta ${user.id}).`)
        return back(req, 'direct=ligado', screen)
    } catch (err) {
        console.error('[SOCIAL] Falha ao conectar o Instagram:', err instanceof Error ? err.message.slice(0, 200) : err)
        return back(req, 'erro=conexao', screen)
    }
}
