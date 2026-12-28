export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { getSupabaseAdmin } from '@/lib/supabase-admin'
import { resolveAccount } from '@/services/team/account'

/** Só o nome das campanhas ativas, para registrar venda no chat (o atendente não lê a tabela). */
export async function GET() {
    const supabase = await createSupabaseServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })

    const { accountId } = await resolveAccount(user.id)
    const { data, error } = await getSupabaseAdmin()
        .from('campaigns')
        .select('id, name')
        .eq('user_id', accountId)
        .eq('is_active', true)
        .limit(20)
    if (error) console.error('[CHAT] Não deu para listar as campanhas:', error.message)

    return NextResponse.json({ campaigns: data || [] })
}
