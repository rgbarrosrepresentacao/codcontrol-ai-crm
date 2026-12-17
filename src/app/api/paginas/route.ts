import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { getSupabaseAdmin } from '@/lib/supabase-admin'
import { validatePageOrder } from '@/services/sales-pages/rules'
import { createOrder, overviewForUser, payOrder, slugTaken } from '@/services/sales-pages/orders'

export const dynamic = 'force-dynamic'

async function currentUser() {
    const supabase = await createSupabaseServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    return user
}

/** Pedidos, páginas no ar e saldo da conta. */
export async function GET() {
    const user = await currentUser()
    if (!user) return NextResponse.json({ error: 'Faça login de novo.' }, { status: 401 })
    return NextResponse.json(await overviewForUser(getSupabaseAdmin(), user.id))
}

/** Novo pedido de página. Já tenta pagar com o saldo. */
export async function POST(req: NextRequest) {
    const user = await currentUser()
    if (!user) return NextResponse.json({ error: 'Faça login de novo.' }, { status: 401 })
    const body = await req.json().catch(() => null)
    if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Pedido inválido.' }, { status: 400 })

    const checked = validatePageOrder(body, user.id)
    if (!checked.ok) return NextResponse.json({ error: checked.errors.join(' ') }, { status: 400 })

    const db = getSupabaseAdmin()
    if (checked.order.product_id) {
        const { data: product } = await db.from('products').select('id').eq('id', checked.order.product_id).eq('user_id', user.id).maybeSingle()
        if (!product) checked.order.product_id = null
    }
    if (await slugTaken(db, checked.order.desired_slug, user.id)) {
        return NextResponse.json({ error: 'Esse endereço já é de outra página. Escolha outro.' }, { status: 409 })
    }

    const created = await createOrder(db, user.id, checked.order)
    if (!created) return NextResponse.json({ error: 'Não consegui registrar o pedido. Tente de novo.' }, { status: 500 })
    const payment = await payOrder(db, user.id, created.id)
    return NextResponse.json({ id: created.id, payment })
}
