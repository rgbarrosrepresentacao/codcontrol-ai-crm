import { NextRequest, NextResponse } from 'next/server'
import { countHit, publishedPage, whatsappTarget } from '@/services/sales-pages/serve'

export const dynamic = 'force-dynamic'

/** Botão "comprar pelo WhatsApp" da página: conta o clique e abre o WhatsApp da loja. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params
    const page = await publishedPage(slug, req.headers.get('host'))
    const target = page ? whatsappTarget(page) : null
    if (!page || !target) return NextResponse.redirect(new URL(`/${slug}`, req.url), 302)
    countHit(page.slug, 'whatsapp')
    return NextResponse.redirect(target, 302)
}
