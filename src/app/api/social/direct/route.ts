import { NextRequest, NextResponse } from 'next/server'
import { currentUser, isUuid } from '../_auth'
import { getSupabaseAdmin } from '@/lib/supabase-admin'
import { directAllowed } from '@/services/social/direct-access'
import { directMeta, disableDirect, syncIceBreakers } from '@/services/social/direct-account'
import { IG_PROVIDER } from '@/services/social/instagram-direct'
import { instagramConfig, siteOrigin } from '@/services/social/instagram'
import { instagramVerifyToken } from '@/services/social/instagram-inbound'

export const dynamic = 'force-dynamic'

/** Situação do Direct da conta, os números de WhatsApp para copiar e, para o admin, o que colar na Meta. */
export async function GET() {
    const user = await currentUser()
    if (!user) return NextResponse.json({ error: 'Faça login de novo.' }, { status: 401 })
    const db = getSupabaseAdmin()
    const access = await directAllowed(db, user.id)
    if (!access.allowed || !instagramConfig().ready) return NextResponse.json({ available: false })

    const { data: rows } = await db.from('whatsapp_instances').select('id, display_name, instance_name, provider_type, status, meta_config')
        .eq('user_id', user.id).order('created_at', { ascending: true })
    const accounts = (rows || []).filter(r => r.provider_type === IG_PROVIDER).map(r => {
        const meta = directMeta(r.meta_config)
        return { id: r.id as string, username: meta.username, on: r.status === 'connected', aiOn: meta.ai_on, sourceInstanceId: meta.source_instance_id }
    })
    const { data: campaigns } = await db.from('campaigns').select('name, trigger_phrase, instance_id')
        .eq('user_id', user.id).eq('is_active', true).order('name')
    const numbers = (rows || []).filter(r => r.provider_type !== IG_PROVIDER)
        .map(r => ({
            id: r.id as string,
            name: (r.display_name || r.instance_name) as string,
            products: (campaigns || []).filter(c => c.instance_id === r.id)
                .map(c => ({ name: c.name as string, trigger: (c.trigger_phrase || '') as string })),
        }))

    return NextResponse.json({
        available: true,
        accounts,
        numbers,
        setup: access.admin ? { webhookUrl: `${siteOrigin()}/api/instagram/webhook`, verifyToken: instagramVerifyToken() } : null,
    })
}

/** Muda de qual número vêm os produtos e o atendimento, ou liga/desliga a resposta da IA. */
export async function PATCH(req: NextRequest) {
    const user = await currentUser()
    if (!user) return NextResponse.json({ error: 'Faça login de novo.' }, { status: 401 })
    const { id, sourceInstanceId, aiOn } = await req.json().catch(() => ({}))
    if (!isUuid(id)) return NextResponse.json({ error: 'Conta inválida.' }, { status: 400 })
    const db = getSupabaseAdmin()
    const { data: row } = await db.from('whatsapp_instances').select('id, meta_config')
        .eq('id', id).eq('user_id', user.id).eq('provider_type', IG_PROVIDER).maybeSingle()
    if (!row) return NextResponse.json({ error: 'Conta não encontrada.' }, { status: 404 })

    const meta = directMeta(row.meta_config)
    if (typeof aiOn === 'boolean') meta.ai_on = aiOn
    if (sourceInstanceId !== undefined) {
        if (!isUuid(sourceInstanceId)) return NextResponse.json({ error: 'Número inválido.' }, { status: 400 })
        const { data: source } = await db.from('whatsapp_instances').select('id')
            .eq('id', sourceInstanceId).eq('user_id', user.id).neq('provider_type', IG_PROVIDER).maybeSingle()
        if (!source) return NextResponse.json({ error: 'Número não encontrado.' }, { status: 404 })
        meta.source_instance_id = sourceInstanceId
    }
    const { error } = await db.from('whatsapp_instances').update({ meta_config: meta, updated_at: new Date().toISOString() }).eq('id', id)
    if (error) return NextResponse.json({ error: 'Não consegui salvar.' }, { status: 500 })
    // Trocou o número: os botões de produto do Direct mudam junto.
    if (sourceInstanceId !== undefined) await syncIceBreakers(db, user.id, meta)
    return NextResponse.json({ ok: true })
}

/** "Atualizar botões": depois de criar, mudar ou desligar uma campanha. */
export async function POST(req: NextRequest) {
    const user = await currentUser()
    if (!user) return NextResponse.json({ error: 'Faça login de novo.' }, { status: 401 })
    const { id } = await req.json().catch(() => ({}))
    if (!isUuid(id)) return NextResponse.json({ error: 'Conta inválida.' }, { status: 400 })
    const db = getSupabaseAdmin()
    if (!(await directAllowed(db, user.id)).allowed) return NextResponse.json({ error: 'A IA no Direct ainda não está liberada para a sua conta.' }, { status: 403 })
    const { data: row } = await db.from('whatsapp_instances').select('id, meta_config')
        .eq('id', id).eq('user_id', user.id).eq('provider_type', IG_PROVIDER).eq('status', 'connected').maybeSingle()
    if (!row) return NextResponse.json({ error: 'Conta não encontrada.' }, { status: 404 })
    const count = await syncIceBreakers(db, user.id, directMeta(row.meta_config))
    if (count === null) return NextResponse.json({ error: 'O Instagram não aceitou os botões agora. Tente de novo.' }, { status: 502 })
    return NextResponse.json({ ok: true, count })
}

/** Desliga o Direct (as conversas continuam no CRM). */
export async function DELETE(req: NextRequest) {
    const user = await currentUser()
    if (!user) return NextResponse.json({ error: 'Faça login de novo.' }, { status: 401 })
    const id = req.nextUrl.searchParams.get('id')
    if (!isUuid(id)) return NextResponse.json({ error: 'Conta inválida.' }, { status: 400 })
    const count = await disableDirect(getSupabaseAdmin(), user.id, { instanceId: id! })
    if (!count) return NextResponse.json({ error: 'Conta não encontrada.' }, { status: 404 })
    return NextResponse.json({ ok: true })
}
