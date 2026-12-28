/**
 * Remover um atendente. O login que foi criado só para atender é apagado;
 * se a pessoa virou cliente (conta própria), só o vínculo com a equipe some.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { MEMBER_STATUS } from './team';

export type RemoveResult = { ok: true } | { ok: false; status: number; error: string };

export async function removeMember(db: SupabaseClient, ownerId: string, rowId: string): Promise<RemoveResult> {
    const fail: RemoveResult = { ok: false, status: 500, error: 'Não consegui remover. Tente de novo.' };

    const { data: row, error } = await db.from('team_members').select('id, member_id').eq('id', rowId).eq('owner_id', ownerId).maybeSingle();
    if (error) {
        console.error('[EQUIPE] Falha ao procurar atendente:', error.message);
        return fail;
    }
    if (!row) return { ok: false, status: 404, error: 'Atendente não encontrado.' };

    // Tira o vínculo primeiro: o acesso acaba aqui, mesmo que o resto falhe.
    const { error: delError } = await db.from('team_members').delete().eq('id', row.id).eq('owner_id', ownerId);
    if (delError) {
        console.error('[EQUIPE] Falha ao remover atendente:', delError.message);
        return fail;
    }

    const memberId = row.member_id as string | null;
    if (!memberId) return { ok: true };

    const { error: convError } = await db.from('conversations').update({ assigned_to: null, assigned_name: null })
        .eq('user_id', ownerId).eq('assigned_to', memberId);
    if (convError) console.error('[EQUIPE] Falha ao soltar as conversas:', convError.message);

    const { data: profile } = await db.from('profiles').select('stripe_subscription_status').eq('id', memberId).maybeSingle();
    if (profile?.stripe_subscription_status === MEMBER_STATUS) {
        const { error: authError } = await db.auth.admin.deleteUser(memberId);
        if (authError) console.error('[EQUIPE] Falha ao apagar o login do atendente:', authError.message);
    }
    return { ok: true };
}
