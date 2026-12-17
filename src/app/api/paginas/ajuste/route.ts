import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { getSupabaseAdmin } from '@/lib/supabase-admin'
import { ownPhotoUrls } from '@/services/sales-pages/rules'
import { createOrder, payOrder } from '@/services/sales-pages/orders'

export const dynamic = 'force-dynamic'

/** Pedido de ajuste numa página pronta (R$ 20). Já tenta pagar com o saldo. */
export async function POST(req: NextRequest) {
    const supabase = await createSupabaseServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Faça login de novo.' }, { status: 401 })
    const body = await req.json().catch(() => null) as { pageId?: unknown; changes?: unknown; photos?: unknown } | null
    const pageId = typeof body?.pageId === 'string' && /^[0-9a-f-]{36}$/i.test(body.pageId) ? body.pageId : null
    const changes = typeof body?.changes === 'string' ? body.changes.trim().slice(0, 3000) : ''
    if (!pageId) return NextResponse.json({ error: 'Escolha a página.' }, { status: 400 })
    if (changes.length < 10) return NextResponse.json({ error: 'Explique o que quer mudar na página.' }, { status: 400 })

    const db = getSupabaseAdmin()
    const { data: page } = await db.from('sales_pages').select('id, slug, title, whatsapp, checkout_url').eq('id', pageId).eq('user_id', user.id).maybeSingle()
    if (!page) return NextResponse.json({ error: 'Página não encontrada.' }, { status: 404 })

    const created = await createOrder(db, user.id, {
        product_id: null, product_name: page.title, description: `Ajuste na página ${page.slug}`, highlights: changes, style: '',
        cta_type: page.checkout_url ? 'link' : 'whatsapp', whatsapp: page.whatsapp, checkout_url: page.checkout_url,
        desired_slug: page.slug, photos: ownPhotoUrls(body?.photos, user.id),
    }, 'ajuste', page.id)
    if (!created) return NextResponse.json({ error: 'Não consegui registrar o pedido. Tente de novo.' }, { status: 500 })
    const payment = await payOrder(db, user.id, created.id)
    return NextResponse.json({ id: created.id, payment })
}
