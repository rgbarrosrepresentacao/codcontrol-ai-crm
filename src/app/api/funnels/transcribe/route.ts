export const dynamic = 'force-dynamic'
export const maxDuration = 60

import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { getSupabaseAdmin } from '@/lib/supabase-admin'
import { oggOpusSeconds } from '@/lib/audio/ogg-opus'
import { keyForFeature, recordAiUsage } from '@/services/ai-credits/wallet'
import { transcriptionCostUsd } from '@/services/ai-credits/pricing'

/** Escreve o que o áudio do funil diz, para a IA saber o que a cliente já ouviu. */
export async function POST(req: NextRequest) {
    const supabase = await createSupabaseServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })

    const { path } = await req.json().catch(() => ({}))
    if (typeof path !== 'string' || !path.startsWith(`${user.id}/`) || path.includes('..')) {
        return NextResponse.json({ error: 'Arquivo inválido' }, { status: 400 })
    }

    try {
        const admin = getSupabaseAdmin()
        const { data: profile } = await admin.from('profiles').select('id, openai_api_key').eq('id', user.id).single()
        if (!profile) return NextResponse.json({ text: null })
        const { key } = await keyForFeature(admin, { ...profile, email: user.email })
        if (!key) return NextResponse.json({ text: null })

        const { data: file } = await admin.storage.from('funnel-assets').download(path)
        if (!file) return NextResponse.json({ error: 'Arquivo não encontrado' }, { status: 404 })
        const bytes = new Uint8Array(await file.arrayBuffer())

        const form = new FormData()
        form.append('file', new File([bytes], `audio.${path.split('.').pop()}`, { type: file.type || 'audio/ogg' }))
        form.append('model', 'whisper-1')
        form.append('language', 'pt')
        const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
            method: 'POST',
            headers: { Authorization: `Bearer ${key}` },
            body: form,
            signal: AbortSignal.timeout(45000),
        })
        if (!res.ok) {
            console.warn('[FUNNEL_TRANSCRIBE] A transcrição falhou:', res.status)
            return NextResponse.json({ text: null })
        }
        const { text } = await res.json()
        const seconds = oggOpusSeconds(bytes)
        const costUsd = seconds ? (seconds / 60) * 0.006 : transcriptionCostUsd(bytes.length)
        await recordAiUsage(key, { kind: 'transcricao', model: 'whisper-1', units: bytes.length, costUsd })
        return NextResponse.json({ text: typeof text === 'string' ? text.trim() : null })
    } catch (err) {
        console.warn('[FUNNEL_TRANSCRIBE] Erro:', err instanceof Error ? err.message : err)
        return NextResponse.json({ text: null })
    }
}
