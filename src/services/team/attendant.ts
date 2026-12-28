/**
 * Quem está atendendo cada conversa: aparece enquanto a IA está pausada,
 * para duas pessoas não responderem o mesmo cliente.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Account } from './account';

export async function attendantName(db: SupabaseClient, account: Account): Promise<string> {
    if (account.member) return account.member.name;
    const { data } = await db.from('profiles').select('name').eq('id', account.userId).maybeSingle();
    return (data?.name as string) || 'Dono';
}

/** Marca (ou solta, com on=false) a conversa. Falha aqui nunca atrapalha o envio. */
export async function markAttendant(db: SupabaseClient, account: Account, where: { conversationId?: string; contactId?: string }, on: boolean): Promise<void> {
    const column = where.conversationId ? 'id' : 'contact_id';
    const value = where.conversationId || where.contactId;
    if (!value) return;
    const values = on
        ? { assigned_to: account.userId, assigned_name: await attendantName(db, account) }
        : { assigned_to: null, assigned_name: null };
    const { error } = await db.from('conversations').update(values).eq(column, value).eq('user_id', account.accountId);
    if (error) console.error('[EQUIPE] Não deu para marcar quem está atendendo:', error.message);
}
