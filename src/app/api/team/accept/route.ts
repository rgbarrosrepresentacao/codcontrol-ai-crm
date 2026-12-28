import { NextRequest, NextResponse } from 'next/server'
import { getSupabaseAdmin } from '@/lib/supabase-admin'
import { acceptInvite } from '@/services/team/accept'
import { checkAccept } from '@/services/team/team'

export const dynamic = 'force-dynamic'

/** Sem login: cria o acesso do atendente a partir do convite. */
export async function POST(req: NextRequest) {
    const input = checkAccept(await req.json().catch(() => ({})))
    if (!input.ok) return NextResponse.json({ error: input.error }, { status: 400 })
    const result = await acceptInvite(getSupabaseAdmin(), input.data)
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status })
    return NextResponse.json({ ok: true })
}
