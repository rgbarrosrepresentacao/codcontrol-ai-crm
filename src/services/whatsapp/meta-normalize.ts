/**
 * Tradução das mensagens da API oficial da Meta para o formato que o atendimento já entende
 * (o mesmo da Evolution). Funções puras, testadas em meta-normalize.test.ts.
 */

export interface MetaInbound {
    id?: string;
    from?: string;
    timestamp?: string;
    type?: string;
    text?: { body?: string };
    interactive?: { button_reply?: { title?: string }; list_reply?: { title?: string } };
    button?: { text?: string; payload?: string };
    image?: { id?: string; caption?: string; mime_type?: string };
    audio?: { id?: string };
    voice?: { id?: string };
    video?: { id?: string; caption?: string };
    document?: { id?: string; caption?: string; filename?: string };
    sticker?: { id?: string };
    location?: { latitude?: number; longitude?: number; name?: string; address?: string };
    contacts?: unknown[];
    referral?: unknown;
}

/** Mídia que precisa ser baixada da Meta para o atendimento funcionar (áudio para transcrever, foto para a IA ver). */
export function metaMediaToDownload(m: MetaInbound): { id: string; kind: 'audio' | 'image' } | null {
    if (m.type === 'audio' || m.type === 'voice') {
        const id = m.audio?.id || m.voice?.id;
        return id ? { id, kind: 'audio' } : null;
    }
    if (m.type === 'image' && m.image?.id) return { id: m.image.id, kind: 'image' };
    return null;
}

/**
 * Monta a "message" no formato da Evolution. Devolve null para o que não é conversa
 * (reação, aviso do sistema, tipo desconhecido).
 */
export function buildEvolutionLikeMessage(m: MetaInbound, mediaUrl?: string): Record<string, unknown> | null {
    const url = mediaUrl || '';
    switch (m.type) {
        case 'text':
            return m.text?.body ? { conversation: m.text.body } : null;
        case 'interactive': {
            const t = m.interactive?.button_reply?.title || m.interactive?.list_reply?.title;
            return t ? { conversation: t } : null;
        }
        case 'button':
            // Clique em botão de modelo (ex.: lembrete) chega como "button".
            return m.button?.text || m.button?.payload ? { conversation: m.button?.text || m.button?.payload } : null;
        case 'audio':
        case 'voice':
            return { audioMessage: { url }, pttMessage: { url } };
        case 'image':
            return { imageMessage: { url, caption: m.image?.caption || undefined, mimetype: m.image?.mime_type || 'image/jpeg' } };
        case 'video':
            return { videoMessage: { caption: m.video?.caption || undefined }, ...(m.video?.caption && { conversation: `[Vídeo] ${m.video.caption}` }) };
        case 'document': {
            const name = m.document?.filename ? `: ${m.document.filename}` : '';
            const cap = m.document?.caption ? ` ${m.document.caption}` : '';
            return { documentMessage: { fileName: m.document?.filename }, conversation: `[Documento${name}]${cap}` };
        }
        case 'sticker':
            return { stickerMessage: {} };
        case 'location':
            return {
                locationMessage: {
                    degreesLatitude: m.location?.latitude,
                    degreesLongitude: m.location?.longitude,
                    name: m.location?.name,
                    address: m.location?.address,
                },
            };
        case 'contacts':
            return { contactsArrayMessage: {} };
        default:
            return null; // reaction, system, unsupported, order...
    }
}

/**
 * Mensagem velha demais para responder: depois de 24 h a Meta não deixa mandar texto livre,
 * e a Meta reenvia avisos que falharam por dias (ex.: número ainda não cadastrado no CRM).
 */
export function isStaleMetaMessage(timestamp: string | number | undefined, now: Date = new Date(), hours = 24): boolean {
    const t = Number(timestamp);
    if (!t) return false;
    return now.getTime() - t * 1000 > hours * 3600 * 1000;
}

export interface MetaStatus {
    id?: string;
    status?: string;
    errors?: { code?: number; title?: string; message?: string; error_data?: { details?: string } }[];
}

/**
 * Confirmação de entrega da Meta → status da mensagem no CRM. Só avança (nunca volta de
 * "lida" para "entregue" quando os avisos chegam fora de ordem).
 */
export function metaStatusUpdate(s: MetaStatus): { status: 'delivered' | 'read' | 'failed'; from: string[]; reason?: string } | null {
    switch (s.status) {
        case 'delivered':
            return { status: 'delivered', from: ['sending', 'sent'] };
        case 'read':
            return { status: 'read', from: ['sending', 'sent', 'delivered'] };
        case 'failed': {
            const e = s.errors?.[0];
            const reason = e ? `${e.code ?? ''} ${e.title || e.message || ''}${e.error_data?.details ? ` — ${e.error_data.details}` : ''}`.trim() : 'sem detalhe';
            return { status: 'failed', from: ['sending', 'sent', 'delivered'], reason };
        }
        default:
            return null;
    }
}

/** Texto curto para a IA a partir de uma localização recebida. */
export function describeLocation(loc: { degreesLatitude?: number; degreesLongitude?: number; name?: string; address?: string } | null | undefined): string {
    if (!loc) return '[Localização]';
    const place = [loc.name, loc.address].filter(Boolean).join(' — ');
    const coords = loc.degreesLatitude != null && loc.degreesLongitude != null ? ` (${loc.degreesLatitude}, ${loc.degreesLongitude})` : '';
    return `[Localização enviada${place ? `: ${place}` : ''}${coords}. Peça o CEP e o endereço escrito para o pedido.]`;
}
