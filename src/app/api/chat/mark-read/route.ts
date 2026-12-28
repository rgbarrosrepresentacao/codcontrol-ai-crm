import { NextRequest, NextResponse } from 'next/server'
import { getSupabaseAdmin } from '@/lib/supabase-admin'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { resolveAccount } from '@/services/team/account'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
    const supabaseAdmin = getSupabaseAdmin()
    try {
        const supabase = await createSupabaseServerClient()
        const { data: { user }, error: authError } = await supabase.auth.getUser()
        if (authError || !user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
        const account = await resolveAccount(user.id, supabaseAdmin)

        const { conversationId } = await req.json()
        if (!conversationId) return NextResponse.json({ error: 'conversationId obrigatório' }, { status: 400 })

        await supabaseAdmin
            .from('conversations')
            .update({ unread_count: 0 })
            .eq('id', conversationId)
            .eq('user_id', account.accountId)

        return NextResponse.json({ success: true })
    } catch (error) {
        console.error('[mark-read]', error)
        return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
    }
}
