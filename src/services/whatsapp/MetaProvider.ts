/**
 * MetaProvider — Provedor de mensagens via API Oficial da Meta (Graph API).
 * Fase inicial: envio de texto simples e validação de token.
 * Não interfere na Evolution API.
 */
import { decrypt } from '@/lib/crypto'

import { GRAPH_API_BASE } from '@/lib/meta-graph'

export interface MetaConfig {
    waba_id: string
    phone_number_id: string
    business_id?: string
    verify_token: string
}

export interface MetaSendResult {
    success: boolean
    message_id?: string
    /** Endereço certo da pessoa no WhatsApp (no Brasil às vezes sem o 9 da frente). Só no envio de modelo. */
    wa_id?: string
    error?: string
    /** Código de erro da Meta. Só no envio de modelo. */
    code?: number
}

export interface MetaTemplateInfo {
    name: string
    status: string
    category: string
    language: string
    /** Texto do corpo, com {{1}}, {{2}}... */
    body: string | null
    /** Partes do modelo (título, corpo, rodapé, botões). */
    components?: { type?: string; format?: string; text?: string; buttons?: { type?: string; url?: string }[] }[]
}

export class MetaProvider {
    private phoneNumberId: string
    private wabaId: string
    private accessToken: string

    constructor(config: MetaConfig, encryptedToken: string) {
        this.phoneNumberId = config.phone_number_id
        this.wabaId = config.waba_id
        this.accessToken = decrypt(encryptedToken)
    }

    /**
     * Cria um novo template na conta WABA.
     */
    async createTemplate(name: string, category: string, language: string, components: any[]): Promise<{ success: boolean; error?: string }> {
        try {
            const url = `${GRAPH_API_BASE}/${this.wabaId}/message_templates`
            const body = {
                name,
                category,
                language,
                components
            }

            const response = await fetch(url, {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${this.accessToken}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(body),
            })

            const data = await response.json()
            if (!response.ok) {
                const metaError = data?.error?.message || 'Erro ao criar template'
                const metaDetails = data?.error?.error_data?.details || ''
                return { 
                    success: false, 
                    error: metaDetails ? `${metaError} (${metaDetails})` : metaError 
                }
            }

            return { success: true }
        } catch (error) {
            return { success: false, error: error instanceof Error ? error.message : 'Erro interno' }
        }
    }

    /**
     * Modelos da conta: nome, situação (APPROVED, PENDING, REJECTED...), categoria,
     * idioma e o texto do corpo. Nunca lança erro: sem resposta da Meta, devolve null.
     */
    async listTemplates(): Promise<MetaTemplateInfo[] | null> {
        try {
            const url = `${GRAPH_API_BASE}/${this.wabaId}/message_templates?fields=name,status,category,language,components&limit=200`
            const response = await fetch(url, { headers: { 'Authorization': `Bearer ${this.accessToken}` } })
            const data = await response.json()
            if (!response.ok) {
                console.error(`[MetaProvider] Não consegui ler os modelos: ${data?.error?.message || response.status}`)
                return null
            }
            const list: unknown[] = Array.isArray(data?.data) ? data.data : []
            return list.map(raw => {
                const t = raw as { name?: string; status?: string; category?: string; language?: string; components?: MetaTemplateInfo['components'] }
                return {
                    name: t.name || '',
                    status: t.status || '',
                    category: t.category || '',
                    language: t.language || '',
                    body: (t.components || []).find(c => c.type === 'BODY')?.text ?? null,
                    components: t.components || [],
                }
            })
        } catch (error) {
            console.error('[MetaProvider] Erro ao ler os modelos:', error instanceof Error ? error.message : error)
            return null
        }
    }

    /**
     * Upload de mídia direto para os servidores da Meta.
     * Retorna o media_id.
     */
    async uploadMedia(fileBuffer: Buffer, mimeType: string): Promise<string | null> {
        const getFilename = (mime: string): string => {
            const mimeToExt: Record<string, string> = {
                'video/mp4': 'mp4',
                'video/3gpp': '3gp',
                'image/jpeg': 'jpg',
                'image/jpg': 'jpg',
                'image/png': 'png',
                'audio/ogg': 'ogg',
                'audio/ogg; codecs=opus': 'ogg',
                'audio/webm': 'webm',
                'audio/webm; codecs=opus': 'webm',
                'audio/mpeg': 'mp3',
                'audio/mp3': 'mp3',
                'application/pdf': 'pdf'
            }
            const cleanMime = mime.split(';')[0].trim().toLowerCase()
            const ext = mimeToExt[cleanMime] || 'bin'
            return `media_${Date.now()}.${ext}`
        }

        const filename = getFilename(mimeType)
        const sizeBytes = fileBuffer.length

        console.log(`[META_MEDIA_UPLOAD_START] Iniciando upload para Meta | mimeType="${mimeType}" | filename="${filename}" | size=${sizeBytes} bytes`)

        try {
            const url = `${GRAPH_API_BASE}/${this.phoneNumberId}/media`
            
            const formData = new FormData()
            const blob = new Blob([new Uint8Array(fileBuffer)], { type: mimeType })
            formData.append('file', blob, filename)
            formData.append('messaging_product', 'whatsapp')
            formData.append('type', mimeType)

            const response = await fetch(url, {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${this.accessToken}`,
                },
                body: formData,
            })

            const data = await response.json()
            if (!response.ok) {
                console.error(`[META_MEDIA_UPLOAD_FAILED] Falha no upload para Meta | HTTP Status: ${response.status} | Response:`, JSON.stringify(data))
                return null
            }

            console.log(`[META_MEDIA_UPLOAD_SUCCESS] Upload concluído com sucesso | mediaId="${data.id}"`)
            return data.id
        } catch (error: any) {
            console.error(`[META_MEDIA_UPLOAD_FAILED] Exceção no upload para Meta | Error: ${error.message}`)
            return null
        }
    }

    /**
     * Envia mídia (imagem, vídeo, áudio, documento) via URL externa ou Media ID.
     */
    async sendMedia(to: string, media: { link?: string, id?: string }, type: 'audio' | 'image' | 'video' | 'document', caption?: string, options: { voice?: boolean } = {}): Promise<MetaSendResult> {
        try {
            const endpoint = `${GRAPH_API_BASE}/${this.phoneNumberId}/messages`
            
            const mediaObject: any = media.id ? { id: media.id } : { link: media.link }
            
            if (caption && (type === 'image' || type === 'video' || type === 'document')) {
                mediaObject.caption = caption
            }
            // Mensagem de voz (aparece como gravada na hora): a Meta exige Ogg/Opus + voice.
            if (type === 'audio' && options.voice) mediaObject.voice = true

            const body = {
                messaging_product: 'whatsapp',
                recipient_type: 'individual',
                to: to.replace(/\D/g, ''),
                type: type,
                [type]: mediaObject
            }

            console.log(`[MetaProvider] Sending ${type} to ${body.to} via ${media.id ? 'ID' : 'link'}...`)

            const response = await fetch(endpoint, {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${this.accessToken}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(body),
            })

            const data = await response.json()
            console.log(`[MetaProvider] Response for ${type}:`, JSON.stringify(data))

            if (!response.ok) {
                const errorMsg = data?.error?.message || `Erro ao enviar ${type}`
                console.error(`[MetaProvider] ❌ Erro no envio de ${type}:`, errorMsg)
                // Recusou a mensagem de voz: manda o mesmo arquivo como áudio comum.
                if (mediaObject.voice) return this.sendMedia(to, media, type, caption)
                return { success: false, error: errorMsg }
            }

            return { success: true, message_id: data?.messages?.[0]?.id }
        } catch (error) {
            const msg = error instanceof Error ? error.message : 'Erro interno'
            console.error(`[MetaProvider] Exceção no envio de ${type}:`, msg)
            return { success: false, error: msg }
        }
    }

    /**
     * Envia mensagem de texto simples via Graph API.
     */
    async sendText(to: string, text: string): Promise<MetaSendResult> {
        try {
            const url = `${GRAPH_API_BASE}/${this.phoneNumberId}/messages`
            const body = {
                messaging_product: 'whatsapp',
                recipient_type: 'individual',
                to: to.replace(/\D/g, ''),
                type: 'text',
                text: { preview_url: false, body: text },
            }

            const response = await fetch(url, {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${this.accessToken}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(body),
            })

            const data = await response.json()

            if (!response.ok) {
                const errorMsg = data?.error?.message || 'Erro de texto da Meta API'
                return { success: false, error: errorMsg }
            }

            return { success: true, message_id: data?.messages?.[0]?.id }
        } catch (error) {
            return { success: false, error: error instanceof Error ? error.message : 'Erro interno' }
        }
    }

    /**
     * Valida o token e Phone Number ID consultando o endpoint de detalhes.
     */
    async validateCredentials(): Promise<{ valid: boolean; error?: string; phone?: string }> {
        try {
            const url = `${GRAPH_API_BASE}/${this.phoneNumberId}?fields=display_phone_number,verified_name`
            const response = await fetch(url, {
                headers: { 'Authorization': `Bearer ${this.accessToken}` },
            })

            const data = await response.json()

            if (!response.ok) {
                const errorMsg = data?.error?.message || 'Token ou Phone Number ID inválido'
                return { valid: false, error: errorMsg }
            }

            return {
                valid: true,
                phone: data.display_phone_number || data.verified_name,
            }
        } catch (error) {
            const msg = error instanceof Error ? error.message : 'Erro de conexão'
            return { valid: false, error: msg }
        }
    }

    /**
     * Lê dados do número na Meta, sem enviar nada (usado pelo Vigia).
     * Devolve o corpo da resposta, com ou sem erro; nunca lança erro.
     */
    async readPhoneNumber(fields: string): Promise<{ ok: boolean; status: number; data: any }> {
        try {
            const response = await fetch(`${GRAPH_API_BASE}/${this.phoneNumberId}?fields=${encodeURIComponent(fields)}`, {
                headers: { 'Authorization': `Bearer ${this.accessToken}` },
                signal: AbortSignal.timeout(15_000),
            })
            const data = await response.json().catch(() => null)
            return { ok: response.ok, status: response.status, data }
        } catch {
            return { ok: false, status: 0, data: null }
        }
    }

    /**
     * Envia um template oficial da Meta.
     */
    async sendTemplate(to: string, templateName: string, languageCode: string = 'pt_BR', components: any[] = []): Promise<MetaSendResult> {
        try {
            const url = `${GRAPH_API_BASE}/${this.phoneNumberId}/messages`
            const body = {
                messaging_product: 'whatsapp',
                recipient_type: 'individual',
                to: to.replace(/\D/g, ''),
                type: 'template',
                template: {
                    name: templateName,
                    language: { code: languageCode },
                    components: components
                }
            }

            console.log(`[MetaProvider] Sending template "${templateName}" to ${body.to}...`)

            const response = await fetch(url, {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${this.accessToken}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(body),
            })

            const data = await response.json()
            console.log(`[MetaProvider] Response for template "${templateName}":`, JSON.stringify(data))

            if (!response.ok) {
                const errorMsg = data?.error?.message || 'Erro ao enviar template da Meta'
                return { success: false, error: errorMsg, code: Number(data?.error?.code) || undefined }
            }

            return { success: true, message_id: data?.messages?.[0]?.id, wa_id: data?.contacts?.[0]?.wa_id }
        } catch (error) {
            const msg = error instanceof Error ? error.message : 'Erro interno'
            console.error(`[MetaProvider] Exceção no envio de template:`, msg)
            return { success: false, error: msg }
        }
    }

    /**
     * Marca a mensagem da cliente como lida (tique azul) e, se pedido, mostra "digitando…"
     * até a resposta sair (a Meta apaga sozinha depois de ~25 s). Nunca lança erro.
     */
    async markAsRead(messageId: string, typing = true): Promise<boolean> {
        try {
            const body: Record<string, unknown> = {
                messaging_product: 'whatsapp',
                status: 'read',
                message_id: messageId,
            }
            if (typing) body.typing_indicator = { type: 'text' }
            const response = await fetch(`${GRAPH_API_BASE}/${this.phoneNumberId}/messages`, {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${this.accessToken}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(body),
            })
            if (!response.ok) {
                const data = await response.json().catch(() => null)
                console.warn(`[MetaProvider] Não marcou como lida: ${data?.error?.message || response.status}`)
                return false
            }
            return true
        } catch (error) {
            console.warn('[MetaProvider] Exceção ao marcar como lida:', error instanceof Error ? error.message : error)
            return false
        }
    }
}
