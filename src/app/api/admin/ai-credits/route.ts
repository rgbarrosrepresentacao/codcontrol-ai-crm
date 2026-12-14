import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { getSupabaseAdmin } from '@/lib/supabase-admin'
import { adminCreditsOverview, grantManualCredit } from '@/services/ai-credits/admin'

export const dynamic = 'force-dynamic'

/** Só o administrador do CodControl. */
async function requireAdmin(): Promise<string | null> {
    const supabase = await createSupabaseServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return null
    const { data: profile } = await supabase.from('profiles').select('is_admin').eq('id', user.id).maybeSingle()
    return profile?.is_admin ? user.id : null
}

export async function GET() {
    if (!(await requireAdmin())) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    try {
        return NextResponse.json(await adminCreditsOverview(getSupabaseAdmin()))
    } catch (err) {
        console.error('[ADMIN_AI_CREDITS] Falha ao montar a visão:', err instanceof Error ? err.message : err)
        return NextResponse.json({ error: 'Não consegui carregar os créditos dos clientes.' }, { status: 500 })
    }
}

const GrantBody = z.object({
    userId: z.string().uuid(),
    reais: z.number().finite(),
    note: z.string().max(200).optional(),
})

export async function POST(req: NextRequest) {
    const adminId = await requireAdmin()
    if (!adminId) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    const parsed = GrantBody.safeParse(await req.json().catch(() => ({})))
    if (!parsed.success) return NextResponse.json({ error: 'Pedido inválido.' }, { status: 400 })
    const result = await grantManualCredit(getSupabaseAdmin(), { userId: parsed.data.userId, reais: parsed.data.reais, note: parsed.data.note || '' })
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 })
    console.log(`[ADMIN_AI_CREDITS] Admin ${adminId} lançou R$ ${parsed.data.reais} para ${parsed.data.userId}.`)
    return NextResponse.json(result)
}
