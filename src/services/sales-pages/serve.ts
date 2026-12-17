import { getSupabaseAdmin } from '@/lib/supabase-admin'
import { isPagesHost, validSlug, whatsappLink } from './rules'

/**
 * Só abre pelo domínio das páginas (ou no computador de testes). Pelo endereço do CRM, nunca:
 * a página do cliente não pode rodar no mesmo endereço do login do CRM.
 */
export function servesPages(host: string | null): boolean {
    if (isPagesHost(host)) return true
    const h = (host || '').split(':')[0]
    return process.env.NODE_ENV !== 'production' && (h === 'localhost' || h === '127.0.0.1')
}

/** Página pública no ar (ou null). */
export async function publishedPage(slug: string, host: string | null) {
    if (!servesPages(host) || !validSlug(slug)) return null
    const { data } = await getSupabaseAdmin().from('sales_pages')
        .select('slug, html, whatsapp, whatsapp_message, checkout_url, status').eq('slug', slug).maybeSingle()
    return data && data.status === 'no_ar' ? data : null
}

/** Conta visita/clique sem nunca atrasar ou derrubar a página. */
export function countHit(slug: string, kind: 'visita' | 'whatsapp' | 'comprar') {
    void Promise.resolve(getSupabaseAdmin().rpc('sales_page_hit', { p_slug: slug, p_kind: kind })).catch(() => {})
}

/** Destino do botão de WhatsApp da página. */
export function whatsappTarget(page: { whatsapp: string | null; whatsapp_message: string | null }): string | null {
    return page.whatsapp ? whatsappLink(page.whatsapp, page.whatsapp_message) : null
}

export const NOT_FOUND_HTML = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Página não encontrada</title><meta name="robots" content="noindex"></head><body style="font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#f6f6f6;color:#333"><div style="text-align:center;padding:24px"><h1 style="font-size:22px;font-weight:600">Página não encontrada</h1><p>Confira o endereço que você recebeu.</p></div></body></html>`
