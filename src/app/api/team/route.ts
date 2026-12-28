import { NextRequest, NextResponse } from 'next/server'
import { requireOwner } from '@/services/team/owner'
import { cleanName, MAX_TEAM_MEMBERS, memberState, type TeamRow } from '@/services/team/team'
import { hashInviteToken, inviteExpiry, newInviteToken } from '@/services/team/invite-token'

export const dynamic = 'force-dynamic'

const COLS = 'id, name, email, member_id, invite_expires_at, accepted_at, created_at'

/** Lista os atendentes da conta. */
export async function GET() {
    const owner = await requireOwner()
    if (!owner.ok) return NextResponse.json({ error: owner.error }, { status: owner.status })

    const { data, error } = await owner.db.from('team_members').select(COLS).eq('owner_id', owner.userId).order('created_at')
    if (error) {
        console.error('[EQUIPE] Falha ao listar:', error.message)
        return NextResponse.json({ error: 'Não consegui carregar a equipe. Tente de novo.' }, { status: 500 })
    }
    const members = ((data || []) as TeamRow[]).map(r => ({ id: r.id, name: r.name, email: r.email, state: memberState(r) }))
    return NextResponse.json({ members, max: MAX_TEAM_MEMBERS })
}

/** Cria um convite. O código do link aparece só agora (no banco fica só o resumo). */
export async function POST(req: NextRequest) {
    const owner = await requireOwner()
    if (!owner.ok) return NextResponse.json({ error: owner.error }, { status: owner.status })

    const body = await req.json().catch(() => ({}))
    const name = cleanName(body?.name)
    if (!name) return NextResponse.json({ error: 'Escreva o nome do atendente.' }, { status: 400 })

    const { count, error: countError } = await owner.db.from('team_members').select('id', { count: 'exact', head: true }).eq('owner_id', owner.userId)
    if (countError) {
        console.error('[EQUIPE] Falha ao contar:', countError.message)
        return NextResponse.json({ error: 'Não consegui criar o convite. Tente de novo.' }, { status: 500 })
    }
    if ((count || 0) >= MAX_TEAM_MEMBERS) {
        return NextResponse.json({ error: `Você pode ter até ${MAX_TEAM_MEMBERS} atendentes. Remova um para convidar outro.` }, { status: 403 })
    }

    const token = newInviteToken()
    const { error } = await owner.db.from('team_members').insert({
        owner_id: owner.userId,
        name,
        invite_token_hash: hashInviteToken(token),
        invite_expires_at: inviteExpiry(),
    })
    if (error) {
        console.error('[EQUIPE] Falha ao criar convite:', error.message)
        return NextResponse.json({ error: 'Não consegui criar o convite. Tente de novo.' }, { status: 500 })
    }
    return NextResponse.json({ token, name })
}
