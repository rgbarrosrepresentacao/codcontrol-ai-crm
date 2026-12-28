import { NextRequest, NextResponse } from 'next/server'
import { getSupabaseAdmin } from '@/lib/supabase-admin'
import { findInvite } from '@/services/team/accept'
import { isInviteToken } from '@/services/team/team'

export const dynamic = 'force-dynamic'

/** Sem login: mostra de quem é o convite. O código vem no corpo, nunca no endereço. */
export async function POST(req: NextRequest) {
    const body = await req.json().catch(() => ({}))
    if (!isInviteToken(body?.token)) return NextResponse.json({ error: 'Link de convite inválido.' }, { status: 400 })
    const invite = await findInvite(getSupabaseAdmin(), body.token)
    if (!invite) return NextResponse.json({ error: 'Este convite não vale mais. Peça um link novo ao dono da loja.' }, { status: 404 })
    return NextResponse.json({ name: invite.name, ownerName: invite.ownerName })
}
