/**
 * Quem pode ligar o Direct. Até a Meta aprovar o aplicativo, só o administrador (dono do
 * CodControl). Depois da aprovação, INSTAGRAM_DIRECT_PUBLIC=true libera para todos.
 */
type Db = ReturnType<typeof import('@/lib/supabase-admin').getSupabaseAdmin>;

export async function directAllowed(db: Db, userId: string): Promise<{ allowed: boolean; admin: boolean }> {
    const { data } = await db.from('profiles').select('is_admin').eq('id', userId).maybeSingle();
    const admin = data?.is_admin === true;
    return { allowed: admin || process.env.INSTAGRAM_DIRECT_PUBLIC === 'true', admin };
}
