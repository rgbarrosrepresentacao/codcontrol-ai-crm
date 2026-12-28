/**
 * Direct do Instagram (API com login do Instagram): enviar mensagens, ler o perfil de quem
 * escreveu e ligar o aviso de mensagem nova. O token nunca é impresso em log.
 */
import { GRAPH_API_VERSION } from '@/lib/meta-graph';

const GRAPH = `https://graph.instagram.com/${GRAPH_API_VERSION}`;

export const IG_PROVIDER = 'INSTAGRAM';
export const IG_SUFFIX = '@instagram';
/** Limite do Instagram por mensagem, em bytes (acento e emoji contam mais de um). */
export const IG_TEXT_LIMIT = 1000;
/** Avisos que o Instagram passa a mandar quando a conta é ligada. */
export const IG_WEBHOOK_FIELDS = 'messages,messaging_postbacks';

export const isInstagramJid = (jid: string | null | undefined): boolean => !!jid && jid.endsWith(IG_SUFFIX);
export const instagramRecipient = (jid: string): string => jid.split('@')[0];

/** Nos avisos ao dono, quem veio do Direct aparece como Instagram (e não como WhatsApp). */
export const labelInstagramContact = (message: string): string =>
    message.replace(/\*WhatsApp:\* (?=@[\w.]+ \(Instagram\)|cliente do Instagram)/g, '*Instagram:* ');

/** O Instagram mostra *negrito* e ~riscado~ com os símbolos: tira as marcas do WhatsApp. */
export function plainForInstagram(text: string): string {
    return text.replace(/\*([^*\n]+)\*/g, '$1').replace(/~([^~\n]+)~/g, '$1');
}

/** Divide o texto em pedaços que cabem no limite, de preferência em quebras de linha. */
export function splitForInstagram(text: string, limit = IG_TEXT_LIMIT): string[] {
    const bytes = (s: string) => Buffer.byteLength(s, 'utf8');
    const parts: string[] = [];
    let rest = text.trim();
    while (bytes(rest) > limit) {
        // Maior começo que cabe, sem partir um emoji ao meio.
        let head = '';
        let size = 0;
        for (const ch of rest) {
            size += bytes(ch);
            if (size > limit) break;
            head += ch;
        }
        const cut = ['\n\n', '\n', '. ', ' '].map(sep => ({ sep, at: head.lastIndexOf(sep) })).find(c => c.at > head.length / 2);
        const end = cut ? cut.at + (cut.sep === '. ' ? 1 : 0) : head.length;
        parts.push(rest.slice(0, end).trim());
        rest = rest.slice(end).trim();
    }
    if (rest) parts.push(rest);
    return parts;
}

export type IgAttachmentType = 'image' | 'video' | 'audio' | 'file';

/** O Instagram aceita este arquivo? Devolve o tipo de envio, ou null se não aceita. */
export function instagramAttachmentType(type: 'image' | 'video' | 'audio' | 'document', url: string): IgAttachmentType | null {
    let path = url;
    try { path = new URL(url).pathname; } catch { path = url.split('?')[0]; }
    const ext = (path.split('.').pop() || '').toLowerCase();
    if (type === 'image') return ['jpg', 'jpeg', 'png'].includes(ext) ? 'image' : null;
    if (type === 'video') return ['mp4', 'mov', 'webm', 'avi'].includes(ext) ? 'video' : null;
    if (type === 'audio') return ['m4a', 'aac', 'wav', 'mp4'].includes(ext) ? 'audio' : null;
    return ext === 'pdf' ? 'file' : null;
}

export const IG_UNSUPPORTED_FILE = 'O Instagram não aceita esse tipo de arquivo (use foto JPG ou PNG, vídeo MP4 ou PDF).';

export class InstagramSendError extends Error {
    constructor(message: string, readonly code?: number, readonly subcode?: number) { super(message); }
}

/** Erro do Instagram em português simples. */
export function instagramErrorText(err: unknown): string {
    const e = err as InstagramSendError;
    if (e?.subcode === 2534022) return 'O Instagram só deixa responder até 24 horas depois da última mensagem da cliente.';
    if (e?.code === 190) return 'O acesso ao Instagram venceu: conecte de novo em Redes sociais.';
    if (e?.code === 551) return 'Esta cliente não pode receber mensagens agora no Instagram.';
    return err instanceof Error ? err.message.slice(0, 200) : 'Falha no Instagram.';
}

async function graph(method: 'GET' | 'POST' | 'DELETE', path: string, token: string, body?: unknown): Promise<Record<string, unknown>> {
    const res = await fetch(`${GRAPH}${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(20_000),
    });
    const json = await res.json().catch(() => ({})) as Record<string, unknown>;
    const error = json.error as { message?: string; code?: number; error_subcode?: number } | undefined;
    if (!res.ok || error) throw new InstagramSendError(error?.message || `HTTP ${res.status}`, error?.code, error?.error_subcode);
    return json;
}

export interface IgSendResult { success: boolean; messageId?: string; error?: string }

async function send(token: string, recipient: string, message: unknown): Promise<IgSendResult> {
    try {
        const r = await graph('POST', '/me/messages', token, { recipient: { id: recipient }, message });
        return { success: true, messageId: r.message_id ? String(r.message_id) : undefined };
    } catch (err) {
        return { success: false, error: instagramErrorText(err) };
    }
}

/** Manda um texto (dividido se passar do limite). Devolve o id do último pedaço. */
export async function sendInstagramText(token: string, recipient: string, text: string): Promise<IgSendResult> {
    let last: IgSendResult = { success: false, error: 'Mensagem vazia.' };
    for (const part of splitForInstagram(plainForInstagram(text))) {
        last = await send(token, recipient, { text: part });
        if (!last.success) break;
    }
    return last;
}

export function sendInstagramAttachment(token: string, recipient: string, type: IgAttachmentType, url: string): Promise<IgSendResult> {
    return send(token, recipient, { attachment: { type, payload: { url } } });
}

/** "digitando…" (ou "visto"). Nunca lança erro. */
export async function sendInstagramAction(token: string, recipient: string, action: 'typing_on' | 'mark_seen'): Promise<void> {
    try {
        await graph('POST', '/me/messages', token, { recipient: { id: recipient }, sender_action: action });
    } catch (err) {
        console.warn('[INSTAGRAM] Não consegui mostrar "digitando":', instagramErrorText(err));
    }
}

/** Nome e @ de quem escreveu. Devolve null se o Instagram não informar. */
export async function instagramProfile(token: string, userId: string): Promise<{ name: string | null; username: string | null } | null> {
    try {
        const r = await graph('GET', `/${encodeURIComponent(userId)}?fields=name,username`, token);
        return { name: r.name ? String(r.name) : null, username: r.username ? String(r.username) : null };
    } catch (err) {
        console.warn('[INSTAGRAM] Não consegui ler o perfil de quem escreveu:', instagramErrorText(err));
        return null;
    }
}

/** O Instagram aceita no máximo 4 botões de início de conversa. */
export const IG_ICE_BREAKER_MAX = 4;
const IG_QUESTION_LIMIT = 80;

/**
 * Um botão por produto. O texto é a frase de gatilho da campanha: ao tocar, ela chega como
 * mensagem e a IA já sabe qual é o produto.
 */
export function iceBreakerQuestions(campaigns: { id: string; name: string; trigger_phrase?: string | null }[]): { question: string; payload: string }[] {
    return campaigns.slice(0, IG_ICE_BREAKER_MAX).map(c => {
        const trigger = (c.trigger_phrase || '').trim();
        const question = trigger && trigger.length <= IG_QUESTION_LIMIT ? trigger : `Quero saber sobre ${c.name}`.slice(0, IG_QUESTION_LIMIT).trim();
        return { question, payload: `produto_${c.id}` };
    });
}

/** Põe os botões que aparecem ao abrir o Direct (lista vazia tira todos). */
export async function setInstagramIceBreakers(token: string, questions: { question: string; payload: string }[]): Promise<void> {
    if (!questions.length) {
        await graph('DELETE', '/me/messenger_profile', token, { fields: ['ice_breakers'] });
        return;
    }
    await graph('POST', '/me/messenger_profile', token, { platform: 'instagram', ice_breakers: [{ call_to_actions: questions, locale: 'default' }] });
}

/** Liga o aviso de mensagem nova para a conta do token. */
export async function subscribeInstagramMessages(token: string): Promise<void> {
    await graph('POST', `/me/subscribed_apps?subscribed_fields=${IG_WEBHOOK_FIELDS}`, token);
}

export async function unsubscribeInstagramMessages(token: string): Promise<void> {
    await graph('DELETE', '/me/subscribed_apps', token);
}
