import { NextRequest, NextResponse } from 'next/server'
import { randomUUID } from 'node:crypto'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { getSupabaseAdmin } from '@/lib/supabase-admin'

export const dynamic = 'force-dynamic'

const TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }
const MAX_BYTES = 8 * 1024 * 1024

/** Foto para a página de venda: vai para page-assets/<conta>/..., pública (aparece na página). */
export async function POST(req: NextRequest) {
    const supabase = await createSupabaseServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Faça login de novo.' }, { status: 401 })

    const form = await req.formData().catch(() => null)
    const file = form?.get('file')
    if (!(file instanceof File)) return NextResponse.json({ error: 'Escolha uma foto.' }, { status: 400 })
    const ext = TYPES[file.type]
    if (!ext) return NextResponse.json({ error: 'Use foto JPG, PNG ou WEBP.' }, { status: 400 })
    if (file.size > MAX_BYTES) return NextResponse.json({ error: 'A foto passa de 8 MB. Mande uma menor.' }, { status: 400 })

    const db = getSupabaseAdmin()
    const path = `${user.id}/${randomUUID()}.${ext}`
    const { error } = await db.storage.from('page-assets').upload(path, Buffer.from(await file.arrayBuffer()), { contentType: file.type, upsert: false })
    if (error) {
        console.error('[PAGINAS] Falha ao subir foto:', error.message)
        return NextResponse.json({ error: 'Não consegui subir a foto. Tente de novo.' }, { status: 500 })
    }
    const { data } = db.storage.from('page-assets').getPublicUrl(path)
    return NextResponse.json({ url: data.publicUrl })
}
