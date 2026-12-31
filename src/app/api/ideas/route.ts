import { NextRequest, NextResponse } from 'next/server'
import { ideaUser, notReady } from '@/services/ideas/access'
import { cleanIdea, newIdeaText, IDEA_MAX, IDEA_MIN, IDEAS_PER_DAY } from '@/services/ideas/rules'
import { notifyUser } from '@/services/push/push'
import { sendToAdmin } from '@/services/signup/source-code-sale'

export const dynamic = 'force-dynamic'

const COLS = 'id, user_id, message, status, reply, created_at'
const SOON = 'O menu de ideias abre em breve.'

/** Minhas ideias; com ?todas=1, o dono do CodControl vê as de todos os clientes. */
export async function GET(req: NextRequest) {
    const me = await ideaUser()
    if (!me.ok) return NextResponse.json({ error: me.error }, { status: me.status })
    const all = req.nextUrl.searchParams.get('todas') === '1'
    if (all && !me.isAdmin) return NextResponse.json({ error: 'Só o administrador.' }, { status: 403 })

    let query = me.db.from('client_ideas').select(COLS).order('created_at', { ascending: false }).limit(200)
    if (!all) query = query.eq('user_id', me.userId)
    const { data, error } = await query
    if (notReady(error)) return NextResponse.json({ error: SOON }, { status: 503 })
    if (error) {
        console.error('[IDEIAS] Falha ao listar:', error.message)
        return NextResponse.json({ error: 'Não consegui carregar as ideias. Tente de novo.' }, { status: 500 })
    }

    let clients = new Map<string, { name: string | null; email: string | null }>()
    if (all && data?.length) {
        const { data: profiles } = await me.db.from('profiles').select('id, name, email').in('id', [...new Set(data.map(i => i.user_id))])
        clients = new Map((profiles || []).map(p => [p.id as string, { name: p.name as string | null, email: p.email as string | null }]))
    }
    return NextResponse.json({
        ideas: (data || []).map(({ user_id, ...idea }) => (all ? { ...idea, client: clients.get(user_id)?.name || clients.get(user_id)?.email || 'Cliente' } : idea)),
    })
}

/** Grava a ideia e avisa o dono do CodControl (aplicativo e WhatsApp). */
export async function POST(req: NextRequest) {
    const me = await ideaUser()
    if (!me.ok) return NextResponse.json({ error: me.error }, { status: me.status })

    const body = await req.json().catch(() => ({}))
    const message = cleanIdea(body?.message)
    if (!message) return NextResponse.json({ error: `Escreva a ideia com ${IDEA_MIN} a ${IDEA_MAX} letras.` }, { status: 400 })

    const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    const { count, error: countError } = await me.db.from('client_ideas').select('id', { count: 'exact', head: true }).eq('user_id', me.userId).gte('created_at', dayAgo)
    if (notReady(countError)) return NextResponse.json({ error: SOON }, { status: 503 })
    if ((count || 0) >= IDEAS_PER_DAY) return NextResponse.json({ error: 'Você já mandou várias ideias hoje. Amanhã pode mandar mais.' }, { status: 429 })

    const { data, error } = await me.db.from('client_ideas').insert({ user_id: me.userId, message }).select(COLS).single()
    if (notReady(error)) return NextResponse.json({ error: SOON }, { status: 503 })
    if (error || !data) {
        console.error('[IDEIAS] Falha ao gravar:', error?.message)
        return NextResponse.json({ error: 'Não consegui enviar a ideia. Tente de novo.' }, { status: 500 })
    }

    const { data: admin } = await me.db.from('profiles').select('id').eq('is_admin', true).not('notification_whatsapp', 'is', null).limit(1).maybeSingle()
    if (admin?.id && admin.id !== me.userId) {
        await notifyUser(admin.id as string, 'alert', { title: '💡 Ideia nova de um cliente', body: message.slice(0, 120), url: '/dashboard/admin/ideias', tag: `ideia-${data.id}` })
        await sendToAdmin(me.db, newIdeaText({ name: me.name, email: me.email }, message))
    }
    return NextResponse.json({ idea: { id: data.id, message: data.message, status: data.status, reply: data.reply, created_at: data.created_at } })
}
