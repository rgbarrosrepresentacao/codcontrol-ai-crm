import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { getSupabaseAdmin } from '@/lib/supabase-admin'
import { adminOverview, adminSetPageStatus, adminSetStatus } from '@/services/sales-pages/orders'
import type { PageOrderStatus } from '@/services/sales-pages/rules'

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
    return NextResponse.json(await adminOverview(getSupabaseAdmin()))
}

const STATUSES: PageOrderStatus[] = ['na_fila', 'em_producao', 'pronta', 'cancelado']

/** { orderId, status, note? } muda o pedido; { pageId, pageStatus } tira do ar / põe de volta. */
export async function PATCH(req: NextRequest) {
    if (!(await requireAdmin())) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    const body = await req.json().catch(() => null) as Record<string, unknown> | null
    const db = getSupabaseAdmin()
    const isId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v)

    if (isId(body?.pageId) && (body?.pageStatus === 'no_ar' || body?.pageStatus === 'fora_do_ar')) {
        const ok = await adminSetPageStatus(db, body.pageId, body.pageStatus)
        return ok ? NextResponse.json({ ok }) : NextResponse.json({ error: 'Não consegui salvar.' }, { status: 500 })
    }
    if (!isId(body?.orderId) || !STATUSES.includes(body?.status as PageOrderStatus)) {
        return NextResponse.json({ error: 'Pedido inválido.' }, { status: 400 })
    }
    const note = typeof body?.note === 'string' ? body.note : undefined
    const result = await adminSetStatus(db, body.orderId, body.status as PageOrderStatus, note)
    return result.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: result.error }, { status: 400 })
}
