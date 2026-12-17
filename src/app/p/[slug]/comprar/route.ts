import { NextRequest, NextResponse } from 'next/server'
import { countHit, publishedPage } from '@/services/sales-pages/serve'

export const dynamic = 'force-dynamic'

/** Botão "comprar" com link de pagamento: conta o clique e leva ao pagamento. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params
    const page = await publishedPage(slug, req.headers.get('host'))
    if (!page?.checkout_url || !/^https:\/\//.test(page.checkout_url)) return NextResponse.redirect(new URL(`/${slug}`, req.url), 302)
    countHit(page.slug, 'comprar')
    return NextResponse.redirect(page.checkout_url, 302)
}
