/**
 * Áudios e fotos das conversas ficam na pasta "chat-media" do Supabase.
 * O endereço guardado nas mensagens continua no formato antigo (".../public/chat-media/...");
 * estas funções puras só leem esse endereço. Servem no navegador e no servidor.
 */

const CHAT_MEDIA_RE = /\/storage\/v1\/object\/(?:public|sign|authenticated)\/chat-media\/([^?#]+)/

/** Caminho do arquivo dentro de chat-media, ou null se o endereço não for de lá. */
export function chatMediaPath(url: string | null | undefined): string | null {
    if (!url || typeof url !== 'string') return null
    const m = url.match(CHAT_MEDIA_RE)
    if (!m) return null
    let path: string
    try {
        path = decodeURIComponent(m[1])
    } catch {
        return null
    }
    const parts = path.split('/')
    if (parts.some(p => !p || p === '.' || p === '..')) return null
    return path
}

/** Endereço para abrir na tela do CRM: arquivos do chat passam pelo /api/media (confere o dono). */
export function mediaViewUrl(url: string): string
export function mediaViewUrl(url: string | null | undefined): string | null | undefined
export function mediaViewUrl(url: string | null | undefined): string | null | undefined {
    const path = chatMediaPath(url)
    if (!path) return url
    return '/api/media/' + path.split('/').map(encodeURIComponent).join('/')
}

export interface ChatMediaOwner {
    userId: string
    instanceIds: string[]
    instanceNames: string[]
}

/**
 * O arquivo é desta conta? Pelo começo do caminho:
 * received-audios|received-images/<nome do número>/..., sent-audios/<id do número>/..., <id do dono>/...
 */
export function chatMediaOwnedBy(path: string, owner: ChatMediaOwner): boolean {
    const [first, second] = path.split('/')
    if (!first || !second) return false
    if (first === 'received-audios' || first === 'received-images') return owner.instanceNames.includes(second)
    if (first === 'sent-audios') return owner.instanceIds.includes(second)
    return first === owner.userId
}

const KNOWLEDGE_MARK_RE = /^\[MÍDIA ENVIADA:\s*([0-9a-fA-F-]{36})\s*(?:\|[^\]]*)?\]$/

/** Foto/vídeo que a IA mandou da base de conhecimento: a mensagem guarda "[MÍDIA ENVIADA: <id> | <nome>]". */
export function knowledgeMediaId(content: string | null | undefined): string | null {
    if (!content || typeof content !== 'string') return null
    const m = content.trim().match(KNOWLEDGE_MARK_RE)
    return m ? m[1].toLowerCase() : null
}

/** Endereço para mostrar a mídia da IA na tela: o arquivo guardado na mensagem ou, nas antigas, pelo id. */
export function knowledgeMediaViewUrl(content: string | null | undefined, mediaUrl?: string | null): string | null {
    const id = knowledgeMediaId(content)
    if (!id) return null
    if (mediaUrl && typeof mediaUrl === 'string' && /^https?:\/\//.test(mediaUrl)) return mediaViewUrl(mediaUrl)
    return '/api/knowledge-media/' + id
}
