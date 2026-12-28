export const dynamic = 'force-dynamic'
import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { getSupabaseAdmin } from '@/lib/supabase-admin'
import { resolveAccount } from '@/services/team/account'

export async function POST(req: NextRequest) {
    try {
        const supabase = await createSupabaseServerClient()
        const { data: { user }, error: authError } = await supabase.auth.getUser()
        if (authError || !user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
        // Atendente não tem permissão direta no banco: grava pelo servidor, só na conta do dono
        const account = await resolveAccount(user.id)
        const db = account.member ? getSupabaseAdmin() : supabase

        const { contactId, name, notes, status } = await req.json()

        if (!contactId) {
            return NextResponse.json({ error: 'ID do contato obrigatório' }, { status: 400 })
        }

        const { error } = await db
            .from('contacts')
            .update({
                name,
                notes,
                status,
                updated_at: new Date().toISOString()
            })
            .eq('id', contactId)
            .eq('user_id', account.accountId)

        if (error) throw error

        return NextResponse.json({ success: true })
    } catch (error: any) {
        console.error('[update-contact] Error:', error)
        return NextResponse.json({ error: error.message || 'Erro ao atualizar contato' }, { status: 500 })
    }
}
