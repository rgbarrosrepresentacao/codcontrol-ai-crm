export const dynamic = 'force-dynamic'
import { NextRequest, NextResponse } from 'next/server'
import { getSupabaseAdmin } from '@/lib/supabase-admin'
import { createSupabaseServerClient } from '@/lib/supabase-server'

export async function GET(req: NextRequest) {
    const adminSupabase = getSupabaseAdmin()
    try {
        const supabase = await createSupabaseServerClient()
        const { data: { user } } = await supabase.auth.getUser()
        if (!user) return NextResponse.json({ error: 'Não autenticado' }, { status: 401 })

        const { data: profile } = await supabase
            .from('profiles')
            .select('is_admin')
            .eq('id', user.id)
            .single()

        // Mostrar apenas as instâncias do usuário atual para organização pessoal
        const { data: instances, error } = await adminSupabase
            .from('whatsapp_instances')
            .select('id, instance_name, status, phone_number, user_id, provider_type')
            .eq('user_id', user.id)
            .neq('provider_type', 'INSTAGRAM')
            .order('created_at', { ascending: false })

        if (error) return NextResponse.json({ error: error.message }, { status: 500 })

        return NextResponse.json({ instances: instances || [] })
    } catch (e: any) {
        return NextResponse.json({ error: e.message }, { status: 500 })
    }
}
