import { NextRequest, NextResponse } from 'next/server'
import { NOT_FOUND_HTML, countHit, publishedPage } from '@/services/sales-pages/serve'

export const dynamic = 'force-dynamic'

/** Página de venda de um cliente (aberta pelo compramix.online/<endereço>). */
export async function GET(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params
    const page = await publishedPage(slug, req.headers.get('host'))
    if (!page) return new NextResponse(NOT_FOUND_HTML, { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8' } })
    countHit(page.slug, 'visita')
    return new NextResponse(page.html, {
        headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'public, max-age=60',
            'X-Content-Type-Options': 'nosniff',
            'Referrer-Policy': 'strict-origin-when-cross-origin',
            'X-Frame-Options': 'SAMEORIGIN',
        },
    })
}
