/**
 * De quem são os dados? Quem atende na equipe trabalha na conta do dono.
 * Só no servidor (usa a chave de serviço).
 */
import { getSupabaseAdmin } from '@/lib/supabase-admin';

export interface Account {
    /** Quem está logado. */
    userId: string;
    /** Dono dos dados: a própria pessoa, ou o dono da equipe dela. */
    accountId: string;
    /** Preenchido só para atendente. */
    member: { name: string } | null;
}

export async function resolveAccount(userId: string, db = getSupabaseAdmin()): Promise<Account> {
    const { data, error } = await db.from('team_members').select('owner_id, name').eq('member_id', userId).maybeSingle();
    // Na dúvida, a pessoa só enxerga a própria conta (nunca a de outra).
    if (error) console.error('[EQUIPE] Não deu para conferir a equipe:', error.message);
    if (!data?.owner_id) return { userId, accountId: userId, member: null };
    return { userId, accountId: data.owner_id as string, member: { name: (data.name as string) || 'Atendente' } };
}
