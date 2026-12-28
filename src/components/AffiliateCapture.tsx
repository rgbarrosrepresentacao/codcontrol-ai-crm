'use client'
import { useEffect } from 'react'
import { rememberAffiliate } from '@/lib/affiliate'

/** Guarda o código do afiliado de quem chegou por um link de divulgação, em qualquer página. */
export function AffiliateCapture() {
    useEffect(() => {
        try { rememberAffiliate(window.location.search, window.localStorage) } catch { /* navegador sem armazenamento */ }
    }, [])
    return null
}
