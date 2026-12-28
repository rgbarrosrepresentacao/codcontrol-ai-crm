import webpush from 'web-push';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import type { PushKind, PushPayload } from './push-content';

/**
 * Envio dos avisos no celular (Web Push). Nunca lança erro: um aviso que falha não pode
 * atrapalhar o atendimento nem o pedido.
 *
 * As chaves do servidor (VAPID) são criadas sozinhas no primeiro uso e guardadas na tabela
 * push_config, que só o servidor lê. Ninguém precisa copiar chave nenhuma.
 */

const SUBJECT = `mailto:suporte@${(process.env.NEXT_PUBLIC_APP_URL || 'https://codcontrolpro.bond').replace(/^https?:\/\//, '').replace(/\/.*$/, '')}`;

let cached: { publicKey: string; privateKey: string } | null = null;

export async function getVapidKeys(): Promise<{ publicKey: string; privateKey: string } | null> {
    if (cached) return cached;
    const db = getSupabaseAdmin();
    const { data, error } = await db.from('push_config').select('vapid_public, vapid_private').eq('id', 1).maybeSingle();
    if (error) {
        console.error('[PUSH] Não deu para ler as chaves:', error.message);
        return null;
    }
    if (data) {
        cached = { publicKey: data.vapid_public, privateKey: data.vapid_private };
        return cached;
    }
    // Primeira vez: cria e guarda. Se dois pedidos chegarem juntos, o segundo só relê.
    const keys = webpush.generateVAPIDKeys();
    await db.from('push_config').upsert({ id: 1, vapid_public: keys.publicKey, vapid_private: keys.privateKey }, { onConflict: 'id', ignoreDuplicates: true });
    const { data: saved } = await db.from('push_config').select('vapid_public, vapid_private').eq('id', 1).maybeSingle();
    if (!saved) return null;
    cached = { publicKey: saved.vapid_public, privateKey: saved.vapid_private };
    return cached;
}

interface SubRow { id: string; endpoint: string; p256dh: string; auth: string }

/** Quem atende na equipe do dono. Na dúvida, ninguém (o dono recebe do mesmo jeito). */
async function teamMemberIds(ownerId: string): Promise<string[]> {
    const { data, error } = await getSupabaseAdmin().from('team_members').select('member_id').eq('owner_id', ownerId).not('member_id', 'is', null);
    if (error) {
        console.error('[PUSH] Não deu para ver a equipe:', error.message);
        return [];
    }
    return (data || []).map(r => r.member_id as string);
}

/** Manda o aviso para todos os aparelhos do usuário que querem esse tipo de aviso. */
export async function notifyUser(userId: string, kind: PushKind | 'test', payload: PushPayload): Promise<number> {
    try {
        const keys = await getVapidKeys();
        if (!keys) return 0;
        const db = getSupabaseAdmin();
        // Aviso de mensagem chega também no celular dos atendentes (venda e alertas, só no do dono).
        const people = kind === 'message' ? [userId, ...(await teamMemberIds(userId))] : [userId];
        let query = db.from('push_subscriptions').select('id, endpoint, p256dh, auth').in('user_id', people);
        if (kind === 'message') query = query.eq('notify_messages', true);
        if (kind === 'sale') query = query.eq('notify_sales', true);
        const { data: subs } = await query;
        if (!subs?.length) return 0;

        const body = JSON.stringify(payload);
        let ok = 0;
        await Promise.all((subs as SubRow[]).map(async (s) => {
            try {
                await webpush.sendNotification(
                    { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
                    body,
                    { vapidDetails: { subject: SUBJECT, publicKey: keys.publicKey, privateKey: keys.privateKey }, // "high": com o celular parado (modo soneca do Android), aviso "normal" fica
                    // preso até a pessoa abrir o app. Mensagem de cliente e venda não podem esperar.
                    TTL: 60 * 60 * 12, timeout: 8000, urgency: 'high' },
                );
                ok++;
                await db.from('push_subscriptions').update({ last_success_at: new Date().toISOString() }).eq('id', s.id);
            } catch (err: unknown) {
                const status = (err as { statusCode?: number })?.statusCode;
                // 404/410: o aparelho desinstalou ou tirou a permissão. Apaga para não tentar de novo.
                if (status === 404 || status === 410) {
                    console.warn(`[PUSH] Aparelho com inscrição vencida (${status}): removido. Ele se cadastra de novo na próxima vez que abrir o app.`);
                    await db.from('push_subscriptions').delete().eq('id', s.id);
                } else {
                    console.error(`[PUSH] Falha ao avisar aparelho (${status ?? 'sem código'}):`, err instanceof Error ? err.message : err);
                }
            }
        }));
        console.log(`[PUSH] ${kind}: ${ok}/${subs.length} aparelho(s) avisado(s).`);
        return ok;
    } catch (err: unknown) {
        console.error('[PUSH] Erro inesperado:', err instanceof Error ? err.message : err);
        return 0;
    }
}
