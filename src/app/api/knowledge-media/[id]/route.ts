import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { getSupabaseAdmin } from '@/lib/supabase-admin'
import { deliverableMediaUrl } from '@/services/storage/chat-media'
import { resolveAccount } from '@/services/team/account'

export const dynamic = 'force-dynamic'

/**
 * Abre a foto/vídeo que a IA mandou (base de conhecimento), para o Chat ao Vivo mostrar igual ao WhatsApp.
 * Só para quem está logado e é dono do arquivo.
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const auth = await createSupabaseServerClient()
    const { data: { user } } = await auth.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Faça login de novo.' }, { status: 401 })

    const { id } = await params
    if (!/^[0-9a-fA-F-]{36}$/.test(id || '')) return NextResponse.json({ error: 'Arquivo inválido.' }, { status: 400 })

    const db = getSupabaseAdmin()
    const { accountId } = await resolveAccount(user.id, db)
    const { data: item } = await db.from('ai_knowledge').select('media_url').eq('id', id).eq('user_id', accountId).maybeSingle()
    if (!item?.media_url) return NextResponse.json({ error: 'Arquivo não encontrado.' }, { status: 404 })

    const url = await deliverableMediaUrl(db, item.media_url as string, 600)
    const res = NextResponse.redirect(url, 302)
    res.headers.set('Cache-Control', 'private, max-age=300')
    return res
}
