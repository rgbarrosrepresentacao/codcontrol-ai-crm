/**
 * Publica os posts agendados (chamado pelo cron a cada minuto) e renova os tokens do Instagram.
 * Cada post anda em passos: cria o rascunho no Instagram → espera ficar pronto (vídeo) → publica.
 * Nunca imprime token. Um post que falha não trava os outros.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { decrypt, encrypt } from '@/lib/crypto';
import { notifyUser } from '@/services/push/push';
import {
    containerStatus, createCarousel, createContainer, publishContainer, refreshToken,
} from './instagram';
import { MAX_ATTEMPTS, PROCESSING_TIMEOUT_MIN, friendlyError, isTemporaryError, needsRefresh, type SocialMediaType } from './rules';

interface PostRow {
    id: string; user_id: string; account_id: string; media_type: SocialMediaType; media_urls: string[]; caption: string;
    scheduled_at: string; status: string; container_id: string | null; child_ids: string[]; attempts: number;
}
interface AccountRow { id: string; user_id: string; external_id: string; username: string | null; access_token_enc: string; status: string }

const LOCK_MS = 3 * 60_000;
const BATCH = 10;

async function claim(db: SupabaseClient, id: string, now: Date): Promise<boolean> {
    const { data } = await db.from('social_posts')
        .update({ status: 'publicando', locked_until: new Date(now.getTime() + LOCK_MS).toISOString(), updated_at: now.toISOString() })
        .eq('id', id)
        .in('status', ['agendado', 'publicando'])
        .or(`locked_until.is.null,locked_until.lt.${now.toISOString()}`)
        .select('id');
    return !!data?.length;
}

async function save(db: SupabaseClient, id: string, patch: Record<string, unknown>) {
    await db.from('social_posts').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id);
}

async function fail(db: SupabaseClient, post: PostRow, raw: string) {
    const msg = friendlyError(raw);
    console.warn(`[SOCIAL] Post ${post.id} com erro: ${raw.slice(0, 200)}`);
    await save(db, post.id, { status: 'erro', error: msg, locked_until: null });
    await notifyUser(post.user_id, 'alert', { title: 'Um post do Instagram não saiu', body: msg, url: '/dashboard/redes-sociais', tag: `social-${post.id}` });
}

/** Avança um post um passo. Devolve o que aconteceu (para o resumo do cron). */
async function step(db: SupabaseClient, post: PostRow, account: AccountRow, now: Date): Promise<'publicado' | 'aguardando' | 'erro'> {
    if (account.status !== 'conectado') {
        await fail(db, post, 'access token session has expired (code 190)');
        return 'erro';
    }
    const token = decrypt(account.access_token_enc);
    const ig = account.external_id;

    try {
        let containerId = post.container_id;
        if (!containerId) {
            if (post.media_type === 'CAROUSEL') {
                const { childIds } = await createContainer(ig, token, post, post.child_ids || []);
                await save(db, post.id, { child_ids: childIds });
                const states = await Promise.all(childIds.map(c => containerStatus(c, token)));
                if (states.some(s => s.code === 'ERROR' || s.code === 'EXPIRED')) throw new Error(states.map(s => s.detail).join(' ') || 'carousel item error');
                if (states.some(s => s.code !== 'FINISHED')) return await wait(db, post, now);
                containerId = await createCarousel(ig, token, childIds, post.caption);
            } else {
                containerId = (await createContainer(ig, token, post)).containerId;
            }
            await save(db, post.id, { container_id: containerId });
        }

        const st = await containerStatus(containerId, token);
        if (st.code === 'ERROR' || st.code === 'EXPIRED') throw new Error(st.detail || `container ${st.code}`);
        if (st.code === 'PUBLISHED') {
            await save(db, post.id, { status: 'publicado', published_at: now.toISOString(), locked_until: null, error: null });
            return 'publicado';
        }
        if (st.code !== 'FINISHED') return await wait(db, post, now);

        const { mediaId, permalink } = await publishContainer(ig, token, containerId);
        await save(db, post.id, { status: 'publicado', media_id: mediaId, permalink, published_at: now.toISOString(), locked_until: null, error: null });
        console.log(`[SOCIAL] Post ${post.id} publicado no Instagram.`);
        return 'publicado';
    } catch (err) {
        const raw = err instanceof Error ? err.message : String(err);
        if (/code 190/.test(raw)) await db.from('social_accounts').update({ status: 'desconectado', last_error: friendlyError(raw), updated_at: now.toISOString() }).eq('id', account.id);
        const attempts = (post.attempts || 0) + 1;
        if (isTemporaryError(raw) && attempts < MAX_ATTEMPTS) {
            await save(db, post.id, { attempts, locked_until: new Date(now.getTime() + 60_000).toISOString() });
            return 'aguardando';
        }
        await fail(db, post, raw);
        return 'erro';
    }
}

/** Vídeo ainda processando no Instagram: tenta de novo no próximo minuto (até o limite). */
async function wait(db: SupabaseClient, post: PostRow, now: Date): Promise<'aguardando' | 'erro'> {
    const minutes = (now.getTime() - new Date(post.scheduled_at).getTime()) / 60_000;
    if (minutes > PROCESSING_TIMEOUT_MIN) {
        await fail(db, post, 'video processing timeout');
        return 'erro';
    }
    await save(db, post.id, { locked_until: new Date(now.getTime() + 45_000).toISOString() });
    return 'aguardando';
}

export async function runSocialPublisher(db: SupabaseClient, now = new Date()) {
    const result = { publicados: 0, aguardando: 0, erros: 0, tokensRenovados: 0 };

    const { data: due } = await db.from('social_posts')
        .select('id, user_id, account_id, media_type, media_urls, caption, scheduled_at, status, container_id, child_ids, attempts')
        .in('status', ['agendado', 'publicando'])
        .lte('scheduled_at', now.toISOString())
        .or(`locked_until.is.null,locked_until.lt.${now.toISOString()}`)
        .order('scheduled_at', { ascending: true })
        .limit(BATCH);

    for (const post of (due || []) as PostRow[]) {
        if (!(await claim(db, post.id, now))) continue;
        const { data: account } = await db.from('social_accounts')
            .select('id, user_id, external_id, username, access_token_enc, status').eq('id', post.account_id).eq('user_id', post.user_id).maybeSingle();
        if (!account) { await fail(db, post, 'conta não encontrada (code 190)'); result.erros++; continue; }
        const r = await step(db, post, account as AccountRow, now);
        if (r === 'publicado') result.publicados++; else if (r === 'aguardando') result.aguardando++; else result.erros++;
    }

    // Renova os tokens perto de vencer (uma passada leve; poucos por vez).
    const soon = new Date(now.getTime() + 11 * 86_400_000).toISOString();
    const { data: accounts } = await db.from('social_accounts')
        .select('id, user_id, access_token_enc, token_expires_at, token_refreshed_at')
        .eq('status', 'conectado').lte('token_expires_at', soon).limit(5);
    for (const a of accounts || []) {
        if (!needsRefresh(a.token_expires_at, a.token_refreshed_at, now)) continue;
        try {
            const r = await refreshToken(decrypt(a.access_token_enc));
            await db.from('social_accounts').update({ access_token_enc: encrypt(r.token), token_expires_at: r.expiresAt, token_refreshed_at: now.toISOString(), updated_at: now.toISOString() }).eq('id', a.id);
            result.tokensRenovados++;
        } catch (err) {
            const raw = err instanceof Error ? err.message : String(err);
            console.warn(`[SOCIAL] Não renovei o token da conta ${a.id}: ${raw.slice(0, 160)}`);
            if (/code 190/.test(raw)) {
                await db.from('social_accounts').update({ status: 'desconectado', last_error: friendlyError(raw), updated_at: now.toISOString() }).eq('id', a.id);
                await notifyUser(a.user_id, 'alert', { title: 'Instagram desconectado', body: 'Conecte o Instagram de novo para os posts agendados saírem.', url: '/dashboard/redes-sociais', tag: `social-acc-${a.id}` });
            }
        }
    }
    return result;
}
