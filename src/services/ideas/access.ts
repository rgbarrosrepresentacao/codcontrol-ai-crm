/** Quem usa o menu de ideias: o dono da conta escreve; o dono do CodControl (admin) lê todas. */
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { getSupabaseAdmin } from '@/lib/supabase-admin'
import { resolveAccount } from '@/services/team/account'

export async function ideaUser() {
    const auth = await createSupabaseServerClient()
    const { data: { user } } = await auth.auth.getUser()
    if (!user) return { ok: false as const, status: 401, error: 'Faça login de novo.' }
    const db = getSupabaseAdmin()
    if ((await resolveAccount(user.id, db)).member) return { ok: false as const, status: 403, error: 'Só o dono da conta envia ideias.' }
    const { data: profile } = await db.from('profiles').select('name, is_admin').eq('id', user.id).maybeSingle()
    return { ok: true as const, db, userId: user.id, email: user.email || null, name: (profile?.name as string | null) || null, isAdmin: profile?.is_admin === true }
}

/** A tabela ainda não foi criada no banco (antes de publicar). */
export const notReady = (error: { code?: string; message?: string } | null) => !!error && (error.code === 'PGRST205' || /schema cache|does not exist/i.test(error.message || ''))
