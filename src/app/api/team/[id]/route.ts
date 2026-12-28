import { NextRequest, NextResponse } from 'next/server'
import { requireOwner } from '@/services/team/owner'
import { removeMember } from '@/services/team/remove'
import { hashInviteToken, inviteExpiry, newInviteToken } from '@/services/team/invite-token'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }
const UUID = /^[0-9a-f-]{36}$/i

/** Link novo para um convite que ainda não foi aceito (o antigo para de valer). */
export async function POST(_req: NextRequest, { params }: Ctx) {
    const owner = await requireOwner()
    if (!owner.ok) return NextResponse.json({ error: owner.error }, { status: owner.status })
    const { id } = await params
    if (!UUID.test(id)) return NextResponse.json({ error: 'Atendente inválido.' }, { status: 400 })

    const token = newInviteToken()
    const { data, error } = await owner.db.from('team_members')
        .update({ invite_token_hash: hashInviteToken(token), invite_expires_at: inviteExpiry() })
        .eq('id', id).eq('owner_id', owner.userId).is('member_id', null)
        .select('name').maybeSingle()
    if (error) {
        console.error('[EQUIPE] Falha ao renovar convite:', error.message)
        return NextResponse.json({ error: 'Não consegui gerar o link. Tente de novo.' }, { status: 500 })
    }
    if (!data) return NextResponse.json({ error: 'Esse atendente já entrou ou foi removido.' }, { status: 404 })
    return NextResponse.json({ token, name: data.name })
}

/** Tira o atendente: ele perde o acesso na hora. */
export async function DELETE(_req: NextRequest, { params }: Ctx) {
    const owner = await requireOwner()
    if (!owner.ok) return NextResponse.json({ error: owner.error }, { status: owner.status })
    const { id } = await params
    if (!UUID.test(id)) return NextResponse.json({ error: 'Atendente inválido.' }, { status: 400 })

    const result = await removeMember(owner.db, owner.userId, id)
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status })
    return NextResponse.json({ ok: true })
}
