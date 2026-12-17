import { NextRequest, NextResponse } from 'next/server'
import { randomBytes } from 'node:crypto'
import { currentUser } from '../../_auth'
import { authorizeUrl, instagramConfig } from '@/services/social/instagram'

export const dynamic = 'force-dynamic'

/** Leva o cliente para o login do Instagram (com uma senha de uso único contra golpe de link). */
export async function GET(req: NextRequest) {
    const user = await currentUser()
    if (!user) return NextResponse.redirect(new URL('/login', req.url))
    if (!instagramConfig().ready) return NextResponse.redirect(new URL('/dashboard/redes-sociais?erro=config', req.url))
    const state = randomBytes(24).toString('hex')
    const res = NextResponse.redirect(authorizeUrl(state))
    res.cookies.set('ig_oauth_state', `${state}.${user.id}`, { httpOnly: true, secure: true, sameSite: 'lax', maxAge: 600, path: '/api/social/instagram' })
    return res
}
