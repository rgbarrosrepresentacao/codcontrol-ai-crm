/**
 * Avisos que o Instagram manda (Direct): conferir a assinatura, separar as mensagens e
 * montar o mesmo formato que o atendimento já usa para o WhatsApp. Só funções puras.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { IG_SUFFIX } from './instagram-direct';

type Env = Record<string, string | undefined>;

function sameText(a: string, b: string): boolean {
    const x = Buffer.from(a);
    const y = Buffer.from(b);
    return x.length === y.length && timingSafeEqual(x, y);
}

/** Chaves com que a Meta pode assinar o aviso (a do Instagram e, se preciso, a do aplicativo). */
export function instagramWebhookSecrets(env: Env = process.env): string[] {
    return [env.INSTAGRAM_APP_SECRET, env.INSTAGRAM_WEBHOOK_APP_SECRET]
        .map(s => (s || '').trim()).filter(Boolean);
}

export function verifyInstagramSignature(rawBody: string, signature: string | null, secrets: string[]): boolean {
    if (!signature) return false;
    return secrets.some(secret => sameText(signature, 'sha256=' + createHmac('sha256', secret).update(rawBody).digest('hex')));
}

/** Código de verificação do webhook: o configurado, ou um fixo calculado a partir da chave do servidor. */
export function instagramVerifyToken(env: Env = process.env): string | null {
    const set = (env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN || '').trim();
    if (set) return set;
    const key = (env.ENCRYPTION_KEY || '').trim();
    return key ? createHmac('sha256', key).update('instagram-webhook-verify').digest('hex').slice(0, 32) : null;
}

interface IgAttachment { type?: string; payload?: { url?: string } }
interface IgReferral { ad_id?: string; source?: string; ads_context_data?: { ad_title?: string } }
interface IgMessaging {
    sender?: { id?: string };
    recipient?: { id?: string };
    timestamp?: number;
    message?: {
        mid?: string;
        text?: string;
        is_echo?: boolean;
        is_deleted?: boolean;
        is_unsupported?: boolean;
        attachments?: IgAttachment[];
        reply_to?: { story?: { url?: string; id?: string } };
        referral?: IgReferral;
    };
    postback?: { mid?: string; title?: string; referral?: IgReferral };
}
export interface IgPayload { object?: string; entry?: { id?: string; messaging?: IgMessaging[] }[] }

export interface IgEvent {
    /** 'message' = a cliente escreveu; 'echo' = saiu da própria conta (dono no app ou o sistema). */
    kind: 'message' | 'echo';
    accountId: string;
    customerId: string;
    mid: string;
    timestamp: number;
    text: string;
    media: { kind: 'image' | 'audio' | 'video'; url: string } | null;
    referral: IgReferral | null;
}

const ATTACHMENT_LABEL: Record<string, string> = {
    share: '[Compartilhou uma publicação]',
    ig_post: '[Compartilhou uma publicação]',
    reel: '[Enviou um Reel]',
    ig_reel: '[Enviou um Reel]',
    story: '[Compartilhou um story]',
    ig_story: '[Compartilhou um story]',
    story_mention: '[Marcou a loja em um story]',
    file: '[Documento]',
};

export function parseInstagramEvents(payload: unknown): IgEvent[] {
    const p = payload as IgPayload | null;
    if (p?.object !== 'instagram') return [];
    const events: IgEvent[] = [];
    for (const entry of p.entry || []) {
        const accountId = String(entry?.id || '');
        if (!accountId) continue;
        for (const m of entry?.messaging || []) {
            const msg = m?.message;
            const post = m?.postback;
            if (!msg && !post) continue;
            if (msg?.is_deleted) continue;
            const sender = String(m.sender?.id || '');
            const echo = !!msg?.is_echo || sender === accountId;
            const customerId = echo ? String(m.recipient?.id || '') : sender;
            // O toque num botão pode vir sem código de mensagem: monta um com quem tocou e a hora.
            const mid = String(msg?.mid || post?.mid || (post && sender ? `pb_${sender}_${Number(m.timestamp) || 0}` : ''));
            if (!mid || !customerId || customerId === accountId) continue;

            let text = String(msg?.text || post?.title || '').trim();
            const first = msg?.attachments?.[0];
            const type = first?.type || '';
            const url = first?.payload?.url || '';
            const media: IgEvent['media'] = url && (type === 'image' || type === 'audio' || type === 'video')
                ? { kind: type, url }
                : null;
            if (msg?.reply_to?.story) text = `(Respondendo ao seu story) ${text}`.trim();
            if (first && !media) text = [ATTACHMENT_LABEL[type] || '[Anexo]', text].filter(Boolean).join(' ');
            if (msg?.is_unsupported && !text && !media) text = '[Mensagem que o Instagram não mostra aqui]';
            if (!text && !media) continue;

            events.push({
                kind: echo ? 'echo' : 'message',
                accountId,
                customerId,
                mid,
                timestamp: Number(m.timestamp) || 0,
                text,
                media,
                referral: msg?.referral || post?.referral || null,
            });
        }
    }
    return events;
}

/** Aviso reenviado muito tempo depois: a IA não responde mensagem velha. */
export function isStaleInstagramEvent(timestamp: number, now = Date.now()): boolean {
    return timestamp > 0 && now - timestamp > 24 * 60 * 60 * 1000;
}

const MEDIA_LABEL = { image: '[Foto]', audio: '[Áudio]', video: '[Vídeo]' } as const;

/** Como a resposta escrita pelo dono no app do Instagram aparece no chat do CRM. */
export function echoContent(ev: IgEvent): { content: string; type: 'text' | 'audio' | 'image' | 'video' } {
    if (!ev.media) return { content: ev.text, type: 'text' };
    return { content: ev.text || MEDIA_LABEL[ev.media.kind], type: ev.media.kind };
}

/** O mesmo formato que o atendimento recebe do WhatsApp. */
export function buildInstagramBody(ev: IgEvent, o: { instanceName: string; mediaUrl?: string; pushName: string | null; username: string | null }) {
    const message = ev.media?.kind === 'image' ? { imageMessage: { url: o.mediaUrl || '', caption: ev.text || undefined } }
        : ev.media?.kind === 'audio' ? { audioMessage: { url: o.mediaUrl || '' } }
            : ev.media?.kind === 'video' ? (ev.text ? { conversation: `[Vídeo] ${ev.text}` } : { videoMessage: {} })
                : { conversation: ev.text };
    const ref = ev.referral;
    return {
        event: 'messages.upsert',
        instance: o.instanceName,
        provider: 'instagram',
        metaAudioUrl: ev.media?.kind === 'audio' ? o.mediaUrl || undefined : undefined,
        metaMediaUrl: ev.media?.kind === 'image' ? o.mediaUrl || undefined : undefined,
        data: {
            key: { fromMe: false, remoteJid: `${ev.customerId}${IG_SUFFIX}`, id: ev.mid },
            message,
            pushName: o.pushName,
            igUsername: o.username,
            // Anúncio de origem (clique no anúncio que abre o Direct): mesmo formato do WhatsApp.
            ...(ref?.ad_id ? { referral: { source_id: ref.ad_id, headline: ref.ads_context_data?.ad_title } } : {}),
        },
    };
}
