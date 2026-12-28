import { NextRequest, NextResponse } from 'next/server'
import { randomBytes } from 'node:crypto'
import { currentUser } from '../../_auth'
import { authorizeUrl, instagramConfig, siteOrigin } from '@/services/social/instagram'
import { directAllowed } from '@/services/social/direct-access'
import { getSupabaseAdmin } from '@/lib/supabase-admin'

export const dynamic = 'force-dynamic'

/** Leva o cliente para o login do Instagram (com uma senha de uso único contra golpe de link). */
export async function GET(req: NextRequest) {
    const user = await currentUser()
    if (!user) return NextResponse.redirect(new URL('/login', siteOrigin()))
    if (!instagramConfig().ready) return NextResponse.redirect(new URL(`/dashboard/${req.nextUrl.searchParams.get('direct') === '1' ? 'direct' : 'redes-sociais'}?erro=config`, siteOrigin()))
    // ?direct=1: além de postar, pede para responder as mensagens do Direct.
    const direct = req.nextUrl.searchParams.get('direct') === '1'
    if (direct && !(await directAllowed(getSupabaseAdmin(), user.id)).allowed) {
        return NextResponse.redirect(new URL('/dashboard/direct?erro=direct_admin', siteOrigin()))
    }
    const state = randomBytes(24).toString('hex')
    const res = NextResponse.redirect(authorizeUrl(state, undefined, direct))
    res.cookies.set('ig_oauth_state', `${state}.${user.id}${direct ? '.direct' : ''}`, { httpOnly: true, secure: true, sameSite: 'lax', maxAge: 600, path: '/api/social/instagram' })
    return res
}
