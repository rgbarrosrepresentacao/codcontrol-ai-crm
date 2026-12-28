/**
 * A conta do Instagram ligada ao Direct é um "número" a mais na tabela whatsapp_instances
 * (provider_type INSTAGRAM), para o chat, o CRM e o atendimento funcionarem iguais.
 * O token continua só em social_accounts. A linha nunca é apagada: apagar levaria junto
 * as conversas. Desligar só marca como desconectado.
 */
import { decrypt } from '@/lib/crypto';
import { IG_PROVIDER, iceBreakerQuestions, setInstagramIceBreakers, subscribeInstagramMessages, unsubscribeInstagramMessages } from './instagram-direct';

type Db = ReturnType<typeof import('@/lib/supabase-admin').getSupabaseAdmin>;

export interface DirectMeta {
    ig_user_id: string;
    username: string | null;
    social_account_id: string;
    /** Número de WhatsApp cujos produtos, campanhas e jeito de atender o Direct usa. */
    source_instance_id: string | null;
    ai_on: boolean;
    /** Campanhas (produtos) que o dono desmarcou para o Direct. */
    off_campaign_ids: string[];
}

export function directMeta(raw: unknown): DirectMeta {
    const m = (raw || {}) as Partial<DirectMeta>;
    return {
        ig_user_id: String(m.ig_user_id || ''),
        username: m.username || null,
        social_account_id: String(m.social_account_id || ''),
        source_instance_id: m.source_instance_id || null,
        ai_on: m.ai_on !== false,
        off_campaign_ids: Array.isArray(m.off_campaign_ids) ? m.off_campaign_ids.map(String) : [],
    };
}

export const instagramContactLabel = (username: string | null | undefined): string =>
    username ? `@${username} (Instagram)` : 'cliente do Instagram';

/** O WhatsApp que o Direct usa enquanto o dono não escolhe outro: o oficial, depois o conectado. */
export function pickSourceInstance<T extends { id: string; provider_type?: string | null; status?: string | null }>(rows: T[]): T | null {
    const whatsapp = rows.filter(r => r.provider_type !== IG_PROVIDER);
    return whatsapp.find(r => r.provider_type === 'META' && r.status === 'connected')
        || whatsapp.find(r => r.provider_type === 'META')
        || whatsapp.find(r => r.status === 'connected')
        || whatsapp[0]
        || null;
}

export async function instagramToken(db: Db, userId: string, meta: DirectMeta): Promise<string> {
    const { data } = await db.from('social_accounts').select('access_token_enc, status')
        .eq('id', meta.social_account_id).eq('user_id', userId).maybeSingle();
    if (!data || data.status !== 'conectado' || !data.access_token_enc) {
        throw new Error('O Instagram está desconectado: conecte de novo no menu Direct do Instagram.');
    }
    return decrypt(data.access_token_enc);
}

export async function findInstagramInstance(db: Db, igUserId: string) {
    const { data, error } = await db.from('whatsapp_instances')
        .select('id, user_id, instance_name, status, meta_config')
        .eq('provider_type', IG_PROVIDER)
        .filter('meta_config->>ig_user_id', 'eq', igUserId)
        .maybeSingle();
    if (error) throw new Error(error.message);
    return data;
}

/**
 * Atualiza os botões de produto do Direct com as campanhas do número escolhido.
 * Devolve quantos botões ficaram, ou null se o Instagram recusou. Nunca lança erro.
 */
export async function syncIceBreakers(db: Db, userId: string, meta: DirectMeta): Promise<number | null> {
    try {
        const { data, error } = meta.source_instance_id
            ? await db.from('campaigns').select('id, name, trigger_phrase')
                .eq('user_id', userId).eq('instance_id', meta.source_instance_id).eq('is_active', true).order('created_at', { ascending: true })
            : { data: [], error: null };
        if (error) throw new Error(error.message);
        const questions = iceBreakerQuestions((data || []).filter(c => !meta.off_campaign_ids.includes(c.id)));
        await setInstagramIceBreakers(await instagramToken(db, userId, meta), questions);
        return questions.length;
    } catch (err) {
        console.warn('[INSTAGRAM] Não consegui atualizar os botões do Direct:', err instanceof Error ? err.message.slice(0, 200) : err);
        return null;
    }
}

/** Liga o Direct da conta: pede o aviso de mensagens ao Instagram e cria (ou religa) o "número". */
export async function connectDirect(
    db: Db,
    userId: string,
    account: { id: string; igUserId: string; username: string | null },
    token: string,
): Promise<{ ok: true } | { ok: false; reason: 'outra_conta' }> {
    const existing = await findInstagramInstance(db, account.igUserId);
    if (existing && existing.user_id !== userId) return { ok: false, reason: 'outra_conta' };

    await subscribeInstagramMessages(token);

    const display = account.username ? `@${account.username}` : 'Instagram';
    const base = { ig_user_id: account.igUserId, username: account.username, social_account_id: account.id };
    if (existing) {
        const old = directMeta(existing.meta_config);
        const { error } = await db.from('whatsapp_instances').update({
            display_name: display,
            status: 'connected',
            webhook_configured: true,
            meta_config: { ...old, ...base },
            updated_at: new Date().toISOString(),
        }).eq('id', existing.id);
        if (error) throw new Error(error.message);
        await syncIceBreakers(db, userId, { ...old, ...base });
        return { ok: true };
    }

    const { data: rows } = await db.from('whatsapp_instances').select('id, provider_type, status')
        .eq('user_id', userId).order('created_at', { ascending: true });
    const meta: DirectMeta = { ...base, source_instance_id: pickSourceInstance(rows || [])?.id || null, ai_on: true, off_campaign_ids: [] };
    const { error } = await db.from('whatsapp_instances').insert({
        user_id: userId,
        instance_name: `ig_${account.igUserId}`,
        display_name: display,
        provider_type: IG_PROVIDER,
        status: 'connected',
        webhook_configured: true,
        meta_config: meta,
    });
    if (error) throw new Error(error.message);
    await syncIceBreakers(db, userId, meta);
    return { ok: true };
}

/** Desliga o Direct (sem apagar conversas). Nunca lança erro. */
export async function disableDirect(db: Db, userId: string, match: { instanceId?: string; socialAccountId?: string }): Promise<number> {
    let query = db.from('whatsapp_instances').select('id, meta_config').eq('user_id', userId).eq('provider_type', IG_PROVIDER);
    if (match.instanceId) query = query.eq('id', match.instanceId);
    if (match.socialAccountId) query = query.filter('meta_config->>social_account_id', 'eq', match.socialAccountId);
    const { data: rows } = await query;

    for (const row of rows || []) {
        try {
            const token = await instagramToken(db, userId, directMeta(row.meta_config));
            await setInstagramIceBreakers(token, []).catch(() => console.warn('[INSTAGRAM] Não consegui tirar os botões do Direct.'));
            await unsubscribeInstagramMessages(token);
        } catch (err) {
            console.warn('[INSTAGRAM] Não consegui desligar o aviso de mensagens:', err instanceof Error ? err.message.slice(0, 200) : err);
        }
        await db.from('whatsapp_instances')
            .update({ status: 'disconnected', webhook_configured: false, updated_at: new Date().toISOString() })
            .eq('id', row.id);
    }
    return rows?.length || 0;
}
