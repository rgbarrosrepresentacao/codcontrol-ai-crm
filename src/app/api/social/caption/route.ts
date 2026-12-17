import { NextRequest, NextResponse } from 'next/server'
import { currentUser } from '../_auth'
import { getSupabaseAdmin } from '@/lib/supabase-admin'
import { chatCompletion } from '@/lib/openai-chat'
import { keyForFeature } from '@/services/ai-credits/wallet'

export const dynamic = 'force-dynamic'

/** Escreve uma legenda com a IA (usa os créditos de IA da conta). */
export async function POST(req: NextRequest) {
    const user = await currentUser()
    if (!user) return NextResponse.json({ error: 'Faça login de novo.' }, { status: 401 })
    const body = await req.json().catch(() => null) as { idea?: unknown } | null
    const idea = typeof body?.idea === 'string' ? body.idea.trim().slice(0, 1500) : ''
    if (idea.length < 5) return NextResponse.json({ error: 'Conte em poucas palavras do que é o post.' }, { status: 400 })

    const db = getSupabaseAdmin()
    const { data: profile } = await db.from('profiles').select('openai_api_key').eq('id', user.id).maybeSingle()
    const ai = await keyForFeature(db, { id: user.id, email: user.email, openai_api_key: profile?.openai_api_key })
    if (!ai.key) return NextResponse.json({ error: ai.error }, { status: 402 })

    const res = await chatCompletion(ai.key, {
        messages: [
            { role: 'system', content: 'Você escreve legendas de Instagram para pequenas lojas brasileiras. Português do Brasil simples, tom próximo, frases curtas, 1 a 3 emojis, chamada para ação no fim e até 5 hashtags relevantes. Máximo de 900 caracteres. Nunca invente preço, prazo, promoção, depoimento ou resultado que não esteja no pedido. Sem promessas de saúde ou milagre. Responda só com a legenda.' },
            { role: 'user', content: idea },
        ],
        maxTokens: 600,
    }, 30_000)
    if (!res.ok) return NextResponse.json({ error: 'A IA não respondeu agora. Tente de novo.' }, { status: 502 })
    const json = await res.json() as { choices?: Array<{ message?: { content?: string | null } }> }
    const caption = (json.choices?.[0]?.message?.content || '').trim().slice(0, 2200)
    if (!caption) return NextResponse.json({ error: 'A IA não respondeu agora. Tente de novo.' }, { status: 502 })
    return NextResponse.json({ caption })
}
