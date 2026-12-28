import { NextRequest, NextResponse } from 'next/server'
import { currentUser, isUuid } from '../_auth'
import { getSupabaseAdmin } from '@/lib/supabase-admin'
import { disableDirect } from '@/services/social/direct-account'

export const dynamic = 'force-dynamic'

/** Desconecta a conta: apaga o token e cancela os posts agendados dela. */
export async function DELETE(req: NextRequest) {
    const user = await currentUser()
    if (!user) return NextResponse.json({ error: 'Faça login de novo.' }, { status: 401 })
    const id = req.nextUrl.searchParams.get('id')
    if (!isUuid(id)) return NextResponse.json({ error: 'Conta inválida.' }, { status: 400 })
    const db = getSupabaseAdmin()
    const now = new Date().toISOString()
    // Antes de apagar o token: desliga o aviso de mensagens do Direct.
    await disableDirect(db, user.id, { socialAccountId: id! })
    const { data } = await db.from('social_accounts').update({ status: 'desconectado', access_token_enc: '', updated_at: now }).eq('id', id).eq('user_id', user.id).select('id')
    if (!data?.length) return NextResponse.json({ error: 'Conta não encontrada.' }, { status: 404 })
    await db.from('social_posts').update({ status: 'cancelado', updated_at: now }).eq('account_id', id).eq('user_id', user.id).eq('status', 'agendado')
    return NextResponse.json({ ok: true })
}
