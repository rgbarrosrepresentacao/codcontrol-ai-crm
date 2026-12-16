import type { SupabaseClient } from '@supabase/supabase-js'
import { chatMediaPath } from '@/lib/chat-media-url'

/**
 * Link que o WhatsApp (Meta/Evolution) consegue buscar mesmo com a pasta chat-media fechada:
 * vale só por pouco tempo. Endereços de fora do chat-media voltam como vieram.
 */
export async function deliverableMediaUrl(db: SupabaseClient, url: string, seconds = 3600): Promise<string> {
    const path = chatMediaPath(url)
    if (!path) return url
    const { data, error } = await db.storage.from('chat-media').createSignedUrl(path, seconds)
    if (error || !data?.signedUrl) {
        console.error('[CHAT_MEDIA] Não foi possível criar o link temporário:', error?.message)
        return url
    }
    return data.signedUrl
}

/** Baixa um arquivo pelo endereço: do chat-media direto pelo servidor; de fora, por fetch normal. */
export async function fetchMediaBuffer(db: SupabaseClient, url: string): Promise<Buffer> {
    const path = chatMediaPath(url)
    if (path) {
        const { data, error } = await db.storage.from('chat-media').download(path)
        if (error || !data) throw new Error(`Falha ao baixar arquivo do chat: ${error?.message || 'vazio'}`)
        return Buffer.from(await data.arrayBuffer())
    }
    const res = await fetch(url)
    if (!res.ok) throw new Error(`Falha ao baixar arquivo da URL (${res.status})`)
    return Buffer.from(await res.arrayBuffer())
}
