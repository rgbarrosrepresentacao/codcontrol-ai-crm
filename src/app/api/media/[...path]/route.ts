import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { getSupabaseAdmin } from '@/lib/supabase-admin'
import { chatMediaOwnedBy } from '@/lib/chat-media-url'
import { resolveAccount } from '@/services/team/account'

export const dynamic = 'force-dynamic'

/**
 * Abre um áudio/foto das conversas (pasta chat-media, fechada).
 * Só para quem está logado e é dono do arquivo; devolve um link que vale 10 minutos.
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
    const auth = await createSupabaseServerClient()
    const { data: { user } } = await auth.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Faça login de novo.' }, { status: 401 })

    const { path: segments } = await params
    if (!Array.isArray(segments) || segments.length < 2 || segments.some(s => !/^[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(s))) {
        return NextResponse.json({ error: 'Arquivo inválido.' }, { status: 400 })
    }
    const path = segments.join('/')

    const db = getSupabaseAdmin()
    const { accountId } = await resolveAccount(user.id, db)
    const { data: instances } = await db.from('whatsapp_instances').select('id, instance_name').eq('user_id', accountId)
    let owned = chatMediaOwnedBy(path, {
        userId: accountId,
        instanceIds: (instances || []).map(i => i.id as string),
        instanceNames: (instances || []).map(i => i.instance_name as string).filter(Boolean),
    })

    // Número já removido da conta: vale se uma mensagem desta conta aponta para o arquivo.
    if (!owned) {
        const like = `*chat-media/${path}*`
        const { data: msg } = await db.from('messages').select('id')
            .eq('user_id', accountId)
            .or(`content.ilike.${like},payload->>audioUrl.ilike.${like}`)
            .limit(1)
        owned = !!msg?.length
    }
    if (!owned) return NextResponse.json({ error: 'Arquivo não encontrado.' }, { status: 404 })

    const { data, error } = await db.storage.from('chat-media').createSignedUrl(path, 600)
    if (error || !data?.signedUrl) return NextResponse.json({ error: 'Arquivo não encontrado.' }, { status: 404 })

    const res = NextResponse.redirect(data.signedUrl, 302)
    res.headers.set('Cache-Control', 'private, max-age=300')
    return res
}
