/**
 * Instagram (API com login do Instagram): conectar a conta e publicar posts.
 * O token nunca é impresso em log. Erros voltam como texto curto, sem o token.
 */
import { GRAPH_API_VERSION } from '@/lib/meta-graph';

const GRAPH = `https://graph.instagram.com/${GRAPH_API_VERSION}`;
const SCOPES = ['instagram_business_basic', 'instagram_business_content_publish'];
/** Para a IA responder no Direct (precisa de aprovação da Meta para contas de clientes). */
export const DIRECT_SCOPE = 'instagram_business_manage_messages';

/** Só o domínio do site (APP_URL às vezes vem com um caminho, ex.: o do webhook). */
export function siteOrigin(env: Record<string, string | undefined> = process.env): string {
    for (const v of [env.NEXT_PUBLIC_APP_URL, env.APP_URL]) {
        try { if (v && v.trim()) return new URL(v.trim()).origin; } catch { /* valor inválido: tenta o próximo */ }
    }
    return 'https://codcontrolpro.bond';
}

export function instagramConfig(env: Record<string, string | undefined> = process.env) {
    const appId = (env.INSTAGRAM_APP_ID || '').trim();
    const appSecret = (env.INSTAGRAM_APP_SECRET || '').trim();
    return { appId, appSecret, redirectUri: `${siteOrigin(env)}/api/social/instagram/callback`, ready: !!(appId && appSecret) };
}

export function authorizeUrl(state: string, env?: Record<string, string | undefined>, direct = false): string {
    const c = instagramConfig(env);
    const scopes = direct ? [...SCOPES, DIRECT_SCOPE] : SCOPES;
    const q = new URLSearchParams({ client_id: c.appId, redirect_uri: c.redirectUri, response_type: 'code', scope: scopes.join(','), state });
    return `https://www.instagram.com/oauth/authorize?${q.toString()}`;
}

export class InstagramError extends Error {}

async function readJson(res: Response): Promise<Record<string, unknown>> {
    const text = await res.text();
    let json: Record<string, unknown> = {};
    try { json = JSON.parse(text); } catch { /* resposta sem JSON */ }
    if (!res.ok || json.error) {
        const e = (json.error || {}) as { message?: string; code?: number; error_user_msg?: string };
        const msg = e.error_user_msg || e.message || (typeof json.error_message === 'string' ? json.error_message : '') || `HTTP ${res.status}`;
        throw new InstagramError(`${msg}${e.code ? ` (code ${e.code})` : ''}`.slice(0, 400));
    }
    return json;
}

async function call(method: 'GET' | 'POST', url: string, params: Record<string, string>, timeoutMs = 30_000): Promise<Record<string, unknown>> {
    const body = new URLSearchParams(params);
    const res = method === 'GET'
        ? await fetch(`${url}?${body.toString()}`, { signal: AbortSignal.timeout(timeoutMs) })
        : await fetch(url, { method: 'POST', body, signal: AbortSignal.timeout(timeoutMs) });
    return readJson(res);
}

/** Código do login → token de 60 dias + dados da conta. */
export async function exchangeCode(code: string): Promise<{ token: string; expiresAt: string; igUserId: string; username: string | null; picture: string | null; permissions: string[] }> {
    const c = instagramConfig();
    const short = await call('POST', 'https://api.instagram.com/oauth/access_token', {
        client_id: c.appId, client_secret: c.appSecret, grant_type: 'authorization_code', redirect_uri: c.redirectUri, code,
    });
    const shortData = (Array.isArray(short.data) ? short.data[0] : short) as { access_token?: string; permissions?: string | string[] };
    if (!shortData?.access_token) throw new InstagramError('O Instagram não devolveu o acesso.');
    const long = await call('GET', 'https://graph.instagram.com/access_token', {
        grant_type: 'ig_exchange_token', client_secret: c.appSecret, access_token: shortData.access_token,
    });
    const token = String(long.access_token || '');
    if (!token) throw new InstagramError('O Instagram não devolveu o acesso de longa duração.');
    const expiresAt = new Date(Date.now() + Number(long.expires_in || 60 * 86_400) * 1000).toISOString();
    const me = await call('GET', `${GRAPH}/me`, { fields: 'user_id,username,profile_picture_url', access_token: token });
    const igUserId = String(me.user_id || me.id || '');
    if (!igUserId) throw new InstagramError('Não consegui ler a conta do Instagram.');
    const permissions = Array.isArray(shortData.permissions) ? shortData.permissions : String(shortData.permissions || '').split(',').filter(Boolean);
    return { token, expiresAt, igUserId, username: (me.username as string) || null, picture: (me.profile_picture_url as string) || null, permissions };
}

export async function refreshToken(token: string): Promise<{ token: string; expiresAt: string }> {
    const r = await call('GET', 'https://graph.instagram.com/refresh_access_token', { grant_type: 'ig_refresh_token', access_token: token });
    return { token: String(r.access_token || token), expiresAt: new Date(Date.now() + Number(r.expires_in || 60 * 86_400) * 1000).toISOString() };
}

function isVideo(url: string) { return /\.(mp4|mov)(\?|$)/i.test(url); }

/** Cria o "rascunho" do post no Instagram. Carrossel: cria os itens e depois o carrossel. */
export async function createContainer(igUserId: string, token: string, p: { media_type: 'IMAGE' | 'CAROUSEL' | 'REELS'; media_urls: string[]; caption: string }, existingChildren: string[] = []): Promise<{ containerId: string; childIds: string[] }> {
    const url = `${GRAPH}/${igUserId}/media`;
    if (p.media_type === 'IMAGE') {
        const r = await call('POST', url, { image_url: p.media_urls[0], caption: p.caption, access_token: token });
        return { containerId: String(r.id), childIds: [] };
    }
    if (p.media_type === 'REELS') {
        const r = await call('POST', url, { media_type: 'REELS', video_url: p.media_urls[0], caption: p.caption, share_to_feed: 'true', access_token: token }, 60_000);
        return { containerId: String(r.id), childIds: [] };
    }
    const childIds = [...existingChildren];
    for (const m of p.media_urls.slice(childIds.length)) {
        const params: Record<string, string> = isVideo(m)
            ? { media_type: 'VIDEO', video_url: m, is_carousel_item: 'true', access_token: token }
            : { image_url: m, is_carousel_item: 'true', access_token: token };
        const r = await call('POST', url, params, 60_000);
        childIds.push(String(r.id));
    }
    return { containerId: '', childIds };
}

export async function createCarousel(igUserId: string, token: string, childIds: string[], caption: string): Promise<string> {
    const r = await call('POST', `${GRAPH}/${igUserId}/media`, { media_type: 'CAROUSEL', children: childIds.join(','), caption, access_token: token });
    return String(r.id);
}

/** FINISHED | IN_PROGRESS | ERROR | EXPIRED | PUBLISHED */
export async function containerStatus(containerId: string, token: string): Promise<{ code: string; detail: string }> {
    const r = await call('GET', `${GRAPH}/${containerId}`, { fields: 'status_code,status', access_token: token });
    return { code: String(r.status_code || ''), detail: String(r.status || '') };
}

export async function publishContainer(igUserId: string, token: string, containerId: string): Promise<{ mediaId: string; permalink: string | null }> {
    const r = await call('POST', `${GRAPH}/${igUserId}/media_publish`, { creation_id: containerId, access_token: token }, 60_000);
    const mediaId = String(r.id);
    let permalink: string | null = null;
    try {
        const m = await call('GET', `${GRAPH}/${mediaId}`, { fields: 'permalink', access_token: token });
        permalink = (m.permalink as string) || null;
    } catch { /* o post saiu; o link é só um extra */ }
    return { mediaId, permalink };
}
