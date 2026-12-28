export const dynamic = 'force-dynamic'
import { NextRequest, NextResponse } from 'next/server'
import { evolutionApi } from '@/lib/evolution'
import { getSupabaseAdmin } from '@/lib/supabase-admin'
import { createSupabaseServerClient } from '@/lib/supabase-server'

export async function DELETE(req: NextRequest) {
    const supabase = await createSupabaseServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Não autenticado' }, { status: 401 })

    const { data: profile } = await supabase.from('profiles').select('is_admin').eq('id', user.id).single()
    const isAdmin = profile?.is_admin || false

    const instance = req.nextUrl.searchParams.get('instance')
    if (!instance) return NextResponse.json({ error: 'Instance required' }, { status: 400 })
    
    // Usamos o Service Role para poder limpar os dados vinculados e a instância sem restrições de RLS/FK
    const supabaseAdmin = getSupabaseAdmin()

    try {
        // 1. Busca a instância para ter certeza que ela existe e pegar o ID interno
        const { data: instData } = await supabaseAdmin
            .from('whatsapp_instances')
            .select('id, user_id, provider_type')
            .eq('instance_name', instance)
            .single()

        if (!instData) {
            return NextResponse.json({ error: 'Instância não encontrada' }, { status: 404 })
        }

        if (instData.user_id !== user.id && !isAdmin) {
            return NextResponse.json({ error: 'Acesso negado' }, { status: 403 })
        }

        // Apagar a conta do Direct levaria junto as conversas: ela só desliga (menu Direct do Instagram).
        if (instData.provider_type === 'INSTAGRAM') {
            return NextResponse.json({ error: 'Para desligar o Direct, use o menu Direct do Instagram.' }, { status: 400 })
        }

        // 2. Tenta deletar na Evolution API primeiro
        try {
            await evolutionApi.deleteInstance(instance)
        } catch (err: any) {
            console.warn(`[Delete Instance] Erro na Evolution (pode ser que já tenha sido removida lá):`, err.message)
        }

        if (instData) {
            console.log(`[Delete Instance] Limpando dados da instância ${instData.id} no banco de dados...`)
            
            // 3. Limpa dados vinculados (Caso não tenha ON DELETE CASCADE no banco)
            // Deletamos mensagens, conversas e contatos vinculados a esta instância específica
            await supabaseAdmin.from('messages').delete().eq('instance_id', instData.id)
            await supabaseAdmin.from('conversations').delete().eq('instance_id', instData.id)
            await supabaseAdmin.from('contacts').delete().eq('instance_id', instData.id)
            
            // 4. Por fim, deleta a instância
            const { error: dbError } = await supabaseAdmin
                .from('whatsapp_instances')
                .delete()
                .eq('id', instData.id)

            if (dbError) throw dbError
        }

        return NextResponse.json({ success: true })
    } catch (error: any) {
        console.error('[Delete Instance] Erro Crítico:', error)
        return NextResponse.json({ error: error.message || 'Erro interno ao remover instância' }, { status: 500 })
    }
}
