import { NextRequest, NextResponse } from 'next/server'
import { currentUser, isUuid } from '../_auth'
import { getSupabaseAdmin } from '@/lib/supabase-admin'
import { validatePost } from '@/services/social/rules'

export const dynamic = 'force-dynamic'

/** Novo post (agora ou agendado). O cron publica no horário. */
export async function POST(req: NextRequest) {
    const user = await currentUser()
    if (!user) return NextResponse.json({ error: 'Faça login de novo.' }, { status: 401 })
    const body = await req.json().catch(() => null)
    if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Pedido inválido.' }, { status: 400 })
    const checked = validatePost(body, user.id)
    if (!checked.ok) return NextResponse.json({ error: checked.errors.join(' ') }, { status: 400 })

    const db = getSupabaseAdmin()
    const { data: account } = await db.from('social_accounts').select('id, status').eq('id', checked.post.account_id).eq('user_id', user.id).maybeSingle()
    if (!account) return NextResponse.json({ error: 'Conta do Instagram não encontrada.' }, { status: 404 })
    if (account.status !== 'conectado') return NextResponse.json({ error: 'Conecte o Instagram de novo antes de postar.' }, { status: 400 })

    const { data, error } = await db.from('social_posts').insert({ user_id: user.id, ...checked.post }).select('id, scheduled_at').single()
    if (error || !data) return NextResponse.json({ error: 'Não consegui salvar o post. Tente de novo.' }, { status: 500 })
    return NextResponse.json(data)
}

/** { id, action: 'cancelar' | 'tentar_de_novo' } */
export async function PATCH(req: NextRequest) {
    const user = await currentUser()
    if (!user) return NextResponse.json({ error: 'Faça login de novo.' }, { status: 401 })
    const body = await req.json().catch(() => null) as { id?: unknown; action?: unknown } | null
    if (!isUuid(body?.id)) return NextResponse.json({ error: 'Post inválido.' }, { status: 400 })
    const db = getSupabaseAdmin()
    const now = new Date().toISOString()
    let query
    if (body.action === 'cancelar') {
        query = db.from('social_posts').update({ status: 'cancelado', updated_at: now }).eq('id', body.id).eq('user_id', user.id).eq('status', 'agendado')
    } else if (body.action === 'tentar_de_novo') {
        query = db.from('social_posts').update({ status: 'agendado', scheduled_at: now, container_id: null, child_ids: [], attempts: 0, error: null, locked_until: null, updated_at: now })
            .eq('id', body.id).eq('user_id', user.id).eq('status', 'erro')
    } else {
        return NextResponse.json({ error: 'Ação inválida.' }, { status: 400 })
    }
    const { data } = await query.select('id')
    if (!data?.length) return NextResponse.json({ error: 'Esse post não pode mais ser mudado.' }, { status: 409 })
    return NextResponse.json({ ok: true })
}
