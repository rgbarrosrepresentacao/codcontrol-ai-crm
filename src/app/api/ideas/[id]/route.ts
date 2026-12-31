import { NextRequest, NextResponse } from 'next/server'
import { ideaUser, notReady } from '@/services/ideas/access'
import { isIdeaStatus, IDEA_MAX, IDEA_STATUS } from '@/services/ideas/rules'
import { notifyUser } from '@/services/push/push'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }
const UUID = /^[0-9a-f-]{36}$/i

/** O dono do CodControl marca o andamento e responde; o cliente recebe o aviso no aplicativo. */
export async function PATCH(req: NextRequest, { params }: Ctx) {
    const me = await ideaUser()
    if (!me.ok) return NextResponse.json({ error: me.error }, { status: me.status })
    if (!me.isAdmin) return NextResponse.json({ error: 'Só o administrador.' }, { status: 403 })
    const { id } = await params
    if (!UUID.test(id)) return NextResponse.json({ error: 'Ideia inválida.' }, { status: 400 })

    const body = await req.json().catch(() => ({}))
    const status: unknown = body?.status
    if (!isIdeaStatus(status)) return NextResponse.json({ error: 'Escolha o andamento.' }, { status: 400 })
    const reply = typeof body.reply === 'string' ? body.reply.trim().slice(0, IDEA_MAX) || null : null

    const { data, error } = await me.db.from('client_ideas')
        .update({ status, reply, updated_at: new Date().toISOString() })
        .eq('id', id).select('user_id').maybeSingle()
    if (notReady(error)) return NextResponse.json({ error: 'O menu de ideias abre em breve.' }, { status: 503 })
    if (error) {
        console.error('[IDEIAS] Falha ao responder:', error.message)
        return NextResponse.json({ error: 'Não consegui salvar. Tente de novo.' }, { status: 500 })
    }
    if (!data) return NextResponse.json({ error: 'Essa ideia não existe mais.' }, { status: 404 })

    if (data.user_id !== me.userId) {
        await notifyUser(data.user_id as string, 'alert', {
            title: `Sua ideia: ${IDEA_STATUS[status]}`,
            body: reply?.slice(0, 120) || 'Toque para ver.',
            url: '/dashboard/ideias',
            tag: `ideia-${id}`,
        })
    }
    return NextResponse.json({ success: true })
}
