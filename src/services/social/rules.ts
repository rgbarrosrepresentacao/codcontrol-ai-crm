/**
 * Postagens nas redes sociais — regras puras (sem banco, sem rede), testáveis com Vitest.
 * Começa pelo Instagram (API com login do Instagram).
 */

export type SocialMediaType = 'IMAGE' | 'CAROUSEL' | 'REELS';
export type SocialPostStatus = 'agendado' | 'publicando' | 'publicado' | 'erro' | 'cancelado';

export const CAPTION_MAX = 2200;
export const HASHTAGS_MAX = 30;
export const CAROUSEL_MIN = 2;
export const CAROUSEL_MAX = 10;
/** Até quanto tempo à frente dá para agendar. */
export const MAX_SCHEDULE_DAYS = 75;
/** Vídeo ainda processando no Instagram: desiste depois disso. */
export const PROCESSING_TIMEOUT_MIN = 30;
/** Tentativas antes de marcar erro (falha temporária do Instagram). */
export const MAX_ATTEMPTS = 4;
/** Renova o token quando faltar menos que isso para vencer (ele dura 60 dias). */
export const REFRESH_BEFORE_DAYS = 10;

export const STATUS_LABEL: Record<SocialPostStatus, string> = {
    agendado: 'Agendado',
    publicando: 'Publicando',
    publicado: 'Publicado',
    erro: 'Deu erro',
    cancelado: 'Cancelado',
};

export const SOCIAL_BUCKET = 'social-media';
export const IMAGE_TYPES = ['image/jpeg'];
export const VIDEO_TYPES = ['video/mp4', 'video/quicktime'];
export const MAX_FILE_BYTES = 100 * 1024 * 1024;

export function countHashtags(caption: string): number {
    return (caption.match(/(^|\s)#[\p{L}\p{N}_]+/gu) || []).length;
}

/** Só aceita arquivos que a própria conta subiu para a pasta dela. */
export function ownMediaUrl(url: unknown, userId: string): url is string {
    if (typeof url !== 'string') return false;
    try {
        const u = new URL(url);
        return u.protocol === 'https:' && u.pathname.includes(`/storage/v1/object/public/${SOCIAL_BUCKET}/${userId}/`);
    } catch {
        return false;
    }
}

export function isVideoUrl(url: string): boolean {
    return /\.(mp4|mov)(\?|$)/i.test(url);
}

export interface PostInput {
    accountId?: unknown;
    mediaType?: unknown;
    mediaUrls?: unknown;
    caption?: unknown;
    scheduledAt?: unknown; // ISO; vazio = agora
}

export interface CleanPost {
    account_id: string;
    media_type: SocialMediaType;
    media_urls: string[];
    caption: string;
    scheduled_at: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Confere o post antes de salvar. Mensagens em português simples. */
export function validatePost(input: PostInput, userId: string, now = new Date()): { ok: true; post: CleanPost } | { ok: false; errors: string[] } {
    const errors: string[] = [];
    const account_id = typeof input.accountId === 'string' && UUID.test(input.accountId) ? input.accountId : '';
    const media_type = (['IMAGE', 'CAROUSEL', 'REELS'] as const).find(t => t === input.mediaType);
    const urls = Array.isArray(input.mediaUrls) ? input.mediaUrls.filter(u => ownMediaUrl(u, userId)) as string[] : [];
    const caption = typeof input.caption === 'string' ? input.caption.replace(/\u0000/g, '').trim() : '';

    if (!account_id) errors.push('Escolha a conta do Instagram.');
    if (!media_type) errors.push('Escolha o tipo de post.');
    if (media_type === 'IMAGE') {
        if (urls.length !== 1 || isVideoUrl(urls[0])) errors.push('Mande 1 foto (JPG).');
    } else if (media_type === 'CAROUSEL') {
        if (urls.length < CAROUSEL_MIN || urls.length > CAROUSEL_MAX) errors.push(`O carrossel precisa de ${CAROUSEL_MIN} a ${CAROUSEL_MAX} fotos ou vídeos.`);
    } else if (media_type === 'REELS') {
        if (urls.length !== 1 || !isVideoUrl(urls[0])) errors.push('Mande 1 vídeo (MP4 ou MOV) para o Reels.');
    }
    if (caption.length > CAPTION_MAX) errors.push(`A legenda passa de ${CAPTION_MAX} letras.`);
    if (countHashtags(caption) > HASHTAGS_MAX) errors.push(`Use no máximo ${HASHTAGS_MAX} hashtags.`);

    let when = now;
    if (typeof input.scheduledAt === 'string' && input.scheduledAt.trim()) {
        const d = new Date(input.scheduledAt);
        if (Number.isNaN(d.getTime())) errors.push('Data de agendamento inválida.');
        else if (d.getTime() < now.getTime() - 5 * 60_000) errors.push('Essa data já passou.');
        else if (d.getTime() > now.getTime() + MAX_SCHEDULE_DAYS * 86_400_000) errors.push(`Dá para agendar até ${MAX_SCHEDULE_DAYS} dias à frente.`);
        else when = d;
    }

    if (errors.length || !media_type) return { ok: false, errors };
    return { ok: true, post: { account_id, media_type, media_urls: urls, caption, scheduled_at: when.toISOString() } };
}

/** O token precisa ser renovado agora? (Instagram só renova token com mais de 24h.) */
export function needsRefresh(expiresAt: string | null, refreshedAt: string | null, now = new Date()): boolean {
    if (!expiresAt) return false;
    const exp = new Date(expiresAt).getTime();
    const age = refreshedAt ? now.getTime() - new Date(refreshedAt).getTime() : Infinity;
    return exp - now.getTime() < REFRESH_BEFORE_DAYS * 86_400_000 && exp > now.getTime() && age > 24 * 3_600_000;
}

/** Erro do Instagram em português simples, para o cliente entender o que fazer. */
export function friendlyError(raw: string | null | undefined): string {
    const t = (raw || '').toLowerCase();
    if (/session has expired|access token|oauth|code 190/.test(t)) return 'A conexão com o Instagram venceu. Conecte o Instagram de novo.';
    if (/aspect ratio|proporç/.test(t)) return 'O tamanho da foto ou do vídeo não é aceito pelo Instagram (use quadrado, vertical 4:5 ou 9:16).';
    if (/only.*jpe?g|image format|unsupported image/.test(t)) return 'O Instagram só aceita foto em JPG.';
    if (/video.*(duration|length)|too (short|long)/.test(t)) return 'A duração do vídeo não é aceita pelo Instagram (Reels: de 3 segundos a 15 minutos).';
    if (/limit|too many|rate/.test(t)) return 'O Instagram limitou os posts por hoje. Tente de novo mais tarde.';
    if (/media.*(download|fetch)|could not (download|fetch)/.test(t)) return 'O Instagram não conseguiu baixar o arquivo. Suba a foto ou o vídeo de novo.';
    if (/permission|not authorized|\(#10\)|\(#200\)/.test(t)) return 'A conta não deu permissão para publicar. Conecte o Instagram de novo e aceite tudo.';
    return 'O Instagram recusou o post. Confira a foto ou o vídeo e tente de novo.';
}

/** Erro temporário (vale tentar de novo no próximo minuto)? */
export function isTemporaryError(raw: string | null | undefined): boolean {
    return /timeout|temporar|try again|unexpected|code 1\b|code 2\b|5\d\d|ECONNRESET|fetch failed/i.test(raw || '');
}

/** Endereço de rede interno/privado? (não deixa o Claude mandar o servidor baixar coisa de dentro da rede) */
export function isPrivateAddress(ip: string): boolean {
    const v = ip.toLowerCase().replace(/^::ffff:/, '');
    if (/^\d+\.\d+\.\d+\.\d+$/.test(v)) {
        const [a, b] = v.split('.').map(Number);
        return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254)
            || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19));
    }
    return v === '::' || v === '::1' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80');
}

/** É JPG de verdade? (olha os primeiros bytes) */
export function looksLikeJpeg(bytes: Uint8Array): boolean {
    return bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

export const IMPORT_MAX_BYTES = 8 * 1024 * 1024;
