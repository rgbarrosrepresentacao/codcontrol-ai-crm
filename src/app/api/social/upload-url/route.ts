import { NextRequest, NextResponse } from 'next/server'
import { randomUUID } from 'node:crypto'
import { currentUser } from '../_auth'
import { getSupabaseAdmin } from '@/lib/supabase-admin'
import { IMAGE_TYPES, MAX_FILE_BYTES, SOCIAL_BUCKET, VIDEO_TYPES } from '@/services/social/rules'

export const dynamic = 'force-dynamic'

const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'video/mp4': 'mp4', 'video/quicktime': 'mov' }

/** Link de envio direto para o armazenamento (o arquivo não passa pelo servidor do CRM). */
export async function POST(req: NextRequest) {
    const user = await currentUser()
    if (!user) return NextResponse.json({ error: 'Faça login de novo.' }, { status: 401 })
    const body = await req.json().catch(() => null) as { contentType?: unknown; size?: unknown } | null
    const type = typeof body?.contentType === 'string' ? body.contentType : ''
    const size = Number(body?.size || 0)
    if (![...IMAGE_TYPES, ...VIDEO_TYPES].includes(type)) return NextResponse.json({ error: 'Use foto JPG ou vídeo MP4/MOV.' }, { status: 400 })
    if (!(size > 0) || size > MAX_FILE_BYTES) return NextResponse.json({ error: 'O arquivo passa de 100 MB.' }, { status: 400 })

    const db = getSupabaseAdmin()
    const path = `${user.id}/${randomUUID()}.${EXT[type]}`
    const { data, error } = await db.storage.from(SOCIAL_BUCKET).createSignedUploadUrl(path)
    if (error || !data) {
        console.error('[SOCIAL] Falha ao criar link de envio:', error?.message)
        return NextResponse.json({ error: 'Não consegui preparar o envio. Tente de novo.' }, { status: 500 })
    }
    const publicUrl = db.storage.from(SOCIAL_BUCKET).getPublicUrl(path).data.publicUrl
    return NextResponse.json({ path, token: data.token, publicUrl })
}
