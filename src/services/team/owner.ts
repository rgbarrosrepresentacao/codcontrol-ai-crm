/** Quem pode mexer na equipe: só o dono da conta, nunca um atendente. */
import { createSupabaseServerClient } from '@/lib/supabase-server';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { resolveAccount } from './account';

export async function requireOwner() {
    const auth = await createSupabaseServerClient();
    const { data: { user } } = await auth.auth.getUser();
    if (!user) return { ok: false as const, status: 401, error: 'Faça login de novo.' };
    const db = getSupabaseAdmin();
    const account = await resolveAccount(user.id, db);
    if (account.member) return { ok: false as const, status: 403, error: 'Só o dono da conta mexe na equipe.' };
    return { ok: true as const, userId: user.id, db };
}
