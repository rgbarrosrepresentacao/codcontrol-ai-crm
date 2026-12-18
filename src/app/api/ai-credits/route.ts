import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { getSupabaseAdmin } from '@/lib/supabase-admin'
import { creditsOverview, setAiMode } from '@/services/ai-credits/wallet'
import { checkoutLink } from '@/lib/offers'

export const dynamic = 'force-dynamic'

/** Tela "Créditos de IA": saldo, estimativa, pacotes e histórico. */
export async function GET() {
    const supabase = await createSupabaseServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    try {
        const overview = await creditsOverview(getSupabaseAdmin(), user.id)
        // Recarga já com o e-mail da conta preenchido: o crédito cai na conta certa.
        const packs = overview.packs.map(p => ({ ...p, checkoutUrl: checkoutLink(p.checkoutUrl, { email: user.email }) }))
        return NextResponse.json({ ...overview, packs })
    } catch (err) {
        console.error('[AI_CREDITS_API] Falha ao montar a tela:', err instanceof Error ? err.message : err)
        return NextResponse.json({ error: 'Não consegui carregar seus créditos agora.' }, { status: 500 })
    }
}

const ModeBody = z.object({
    mode: z.enum(['credits', 'own_key']),
    key: z.string().max(300).optional(),
})

/** Troca entre "Créditos CodControl" e "minha própria chave da OpenAI". */
export async function POST(req: NextRequest) {
    const supabase = await createSupabaseServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    const parsed = ModeBody.safeParse(await req.json().catch(() => ({})))
    if (!parsed.success) return NextResponse.json({ error: 'Pedido inválido.' }, { status: 400 })
    const result = await setAiMode(getSupabaseAdmin(), user.id, parsed.data.mode, parsed.data.key)
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 })
    return NextResponse.json({ ok: true })
}
