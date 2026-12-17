import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { getSupabaseAdmin } from '@/lib/supabase-admin'
import { payOrder } from '@/services/sales-pages/orders'

export const dynamic = 'force-dynamic'

/** Paga um pedido que ficou aguardando (depois de recarregar o saldo). */
export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const supabase = await createSupabaseServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Faça login de novo.' }, { status: 401 })
    const { id } = await params
    if (!/^[0-9a-f-]{36}$/i.test(id || '')) return NextResponse.json({ error: 'Pedido inválido.' }, { status: 400 })
    const payment = await payOrder(getSupabaseAdmin(), user.id, id)
    if (payment === 'nao_encontrado') return NextResponse.json({ error: 'Pedido não encontrado.' }, { status: 404 })
    return NextResponse.json({ payment })
}
