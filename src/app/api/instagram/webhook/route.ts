export const dynamic = 'force-dynamic'
/**
 * Webhook do Direct do Instagram.
 * GET  → validação do webhook (hub.verify_token + hub.challenge)
 * POST → mensagens das clientes viram jobs no formato da Evolution; respostas escritas pelo dono
 *        direto no app do Instagram entram no chat do CRM (e a IA espera, como no WhatsApp).
 */
import { after, NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import { getSupabaseAdmin } from '@/lib/supabase-admin'
import { safeEqual } from '@/services/whatsapp/rules'
import { directMeta, findInstagramInstance, instagramToken, type DirectMeta } from '@/services/social/direct-account'
import { instagramProfile, IG_SUFFIX } from '@/services/social/instagram-direct'
import {
    buildInstagramBody, echoContent, instagramVerifyToken, instagramWebhookSecrets, isStaleInstagramEvent,
    parseInstagramEvents, verifyInstagramSignature, type IgEvent,
} from '@/services/social/instagram-inbound'

/** Tempo de espera antes de tratar o "eco": o sistema precisa gravar o que ele mesmo mandou. */
const ECHO_WAIT_MS = 15_000
const MAX_MEDIA_BYTES = 20 * 1024 * 1024

export async function GET(request: NextRequest) {
    const { searchParams } = new URL(request.url)
    const mode = searchParams.get('hub.mode')
    const token = searchParams.get('hub.verify_token')
    const challenge = searchParams.get('hub.challenge')
    if (mode === 'subscribe' && challenge && safeEqual(token, instagramVerifyToken())) {
        console.log('[INSTAGRAM] Webhook validado pela Meta.')
        return new Response(challenge, { status: 200, headers: { 'Content-Type': 'text/plain' } })
    }
    return new Response('Forbidden', { status: 403 })
}

const EXT_BY_MIME: Record<string, string> = {
    'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp',
    'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/mpeg': 'mp3', 'audio/ogg': 'ogg', 'audio/wav': 'wav',
    'video/mp4': 'mp4',
}

/** Baixa o arquivo que veio na mensagem e guarda na pasta do chat. Devolve o endereço ou ''. */
async function saveMedia(url: string, kind: 'image' | 'audio' | 'video', instanceName: string): Promise<string> {
    try {
        const res = await fetch(url, { signal: AbortSignal.timeout(15_000) })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const buffer = Buffer.from(await res.arrayBuffer())
        if (buffer.length > MAX_MEDIA_BYTES) throw new Error('arquivo grande demais')
        let mime = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
        // Áudio do Direct costuma vir como vídeo MP4 (só com a trilha de som).
        if (kind === 'audio' && mime === 'video/mp4') mime = 'audio/mp4'
        const ext = EXT_BY_MIME[mime] || (kind === 'image' ? 'jpg' : kind === 'audio' ? 'm4a' : 'mp4')
        const folder = kind === 'audio' ? 'received-audios' : 'received-images'
        const path = `${folder}/${instanceName}/${crypto.randomUUID()}.${ext}`
        const db = getSupabaseAdmin()
        const { error } = await db.storage.from('chat-media').upload(path, buffer, { contentType: mime || undefined })
        if (error) throw new Error(error.message)
        return db.storage.from('chat-media').getPublicUrl(path).data.publicUrl
    } catch (err) {
        console.error('[INSTAGRAM] Não consegui guardar a mídia recebida:', err instanceof Error ? err.message : err)
        return ''
    }
}

/** Nome de quem escreveu: o que já está no CRM; senão, o do perfil do Instagram. */
async function senderName(userId: string, meta: DirectMeta, customerId: string): Promise<{ pushName: string | null; username: string | null }> {
    const db = getSupabaseAdmin()
    const { data: contact } = await db.from('contacts').select('push_name')
        .eq('user_id', userId).eq('whatsapp_id', `${customerId}${IG_SUFFIX}`).maybeSingle()
    const known = contact?.push_name || null
    try {
        const profile = await instagramProfile(await instagramToken(db, userId, meta), customerId)
        if (profile) return { pushName: known || profile.name || (profile.username ? `@${profile.username}` : null), username: profile.username }
    } catch (err) {
        console.warn('[INSTAGRAM] Perfil indisponível:', err instanceof Error ? err.message : err)
    }
    return { pushName: known, username: null }
}

type Instance = { id: string; user_id: string; instance_name: string }

/** Resposta escrita pelo dono no app do Instagram: entra no chat (o que o sistema mandou é ignorado). */
async function recordOwnerReply(instance: Instance, ev: IgEvent): Promise<void> {
    const db = getSupabaseAdmin()
    const { data: sent } = await db.from('messages').select('id').eq('instance_id', instance.id).eq('message_id', ev.mid).limit(1)
    if (sent?.length) return

    const { data: contact } = await db.from('contacts').select('id')
        .eq('user_id', instance.user_id).eq('whatsapp_id', `${ev.customerId}${IG_SUFFIX}`).maybeSingle()
    if (!contact) return
    const { data: conversation } = await db.from('conversations').select('id')
        .eq('user_id', instance.user_id).eq('contact_id', contact.id).maybeSingle()
    if (!conversation) return

    const { content, type } = echoContent(ev)
    // Segunda conferência, para o caso de o sistema não ter guardado o id do que mandou.
    const since = new Date(Date.now() - 3 * 60_000).toISOString()
    const { data: recent } = await db.from('messages').select('content, type, ai_generated, message_id')
        .eq('conversation_id', conversation.id).eq('from_me', true).gte('created_at', since)
    const same = (recent || []).some(r => ev.media
        ? r.type !== 'text' && !r.message_id
        : String(r.content || '').replace(/[*~]/g, '').includes(content.replace(/[*~]/g, '')))
    if (same) return

    const { error } = await db.from('messages').insert({
        user_id: instance.user_id,
        conversation_id: conversation.id,
        instance_id: instance.id,
        contact_id: contact.id,
        from_me: true,
        content,
        type,
        ai_generated: false,
        status: 'sent',
        message_id: ev.mid,
    })
    if (error) {
        console.error('[INSTAGRAM] Não gravei a resposta escrita no app:', error.message)
        return
    }
    await db.from('conversations').update({ last_message: content, last_message_at: new Date().toISOString() }).eq('id', conversation.id)
    console.log('[INSTAGRAM] Resposta do dono pelo app registrada no chat.')
}

export async function POST(request: NextRequest) {
    const rawBody = await request.text()
    const secrets = instagramWebhookSecrets()
    if (!secrets.length) return NextResponse.json({ error: 'Instagram não configurado' }, { status: 503 })
    if (!verifyInstagramSignature(rawBody, request.headers.get('x-hub-signature-256'), secrets)) {
        console.error('[INSTAGRAM] Assinatura do webhook inválida ou ausente. Aviso rejeitado.')
        return NextResponse.json({ error: 'Assinatura inválida' }, { status: 401 })
    }

    let payload: unknown
    try {
        payload = JSON.parse(rawBody)
    } catch {
        return NextResponse.json({ error: 'Payload inválido' }, { status: 400 })
    }

    try {
        const db = getSupabaseAdmin()
        const echoes: { instance: Instance; ev: IgEvent }[] = []
        let jobsCreated = 0
        // Mensagem que não entrou na fila: no fim responde 500 para a Meta reenviar o aviso.
        // O que já entrou não duplica no reenvio (a fila recusa o mesmo código de mensagem).
        let saveFailed = false

        const events = parseInstagramEvents(payload)
        console.log(`[INSTAGRAM] Aviso da Meta recebido e conferido (${events.length} mensagem(ns)).`)

        for (const ev of events) {
            const instance = await findInstagramInstance(db, ev.accountId)
            if (!instance || instance.status !== 'connected') {
                console.warn('[INSTAGRAM] Aviso de uma conta que não está com o Direct ligado. Ignorado.')
                continue
            }
            if (isStaleInstagramEvent(ev.timestamp)) continue
            if (ev.kind === 'echo') {
                echoes.push({ instance, ev })
                continue
            }

            const meta = directMeta(instance.meta_config)
            const mediaUrl = ev.media ? await saveMedia(ev.media.url, ev.media.kind, instance.instance_name) : ''
            const { pushName, username } = await senderName(instance.user_id, meta, ev.customerId)
            const body = buildInstagramBody(ev, { instanceName: instance.instance_name, mediaUrl, pushName, username })

            const correlationId = crypto.randomUUID()
            const { error } = await db.from('webhook_jobs').insert({
                correlation_id: correlationId,
                provider: 'instagram',
                instance_name: instance.instance_name,
                event_type: 'messages.upsert',
                provider_event_id: ev.mid,
                payload: body,
                status: 'pending',
            })
            if (error && error.code !== '23505') {
                saveFailed = true
                console.error(`[INSTAGRAM] [${correlationId}] Erro ao registrar a mensagem na fila:`, error.message)
            } else if (!error) {
                jobsCreated++
            }
        }

        if (jobsCreated > 0) {
            const origin = `http://127.0.0.1:${process.env.PORT || 3000}`
            fetch(`${origin}/api/cron/webhook-jobs`, { headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` } })
                .catch(err => console.error('[INSTAGRAM] Não disparei a fila:', err.message))
        }
        if (echoes.length) {
            after(async () => {
                await new Promise(r => setTimeout(r, ECHO_WAIT_MS))
                for (const { instance, ev } of echoes) {
                    await recordOwnerReply(instance, ev).catch(err => console.error('[INSTAGRAM] Erro no eco:', err instanceof Error ? err.message : err))
                }
            })
        }
        if (saveFailed) return NextResponse.json({ error: 'Erro ao gravar a mensagem' }, { status: 500 })
        return NextResponse.json({ status: 'ok' })
    } catch (error) {
        console.error('[INSTAGRAM] Erro no processamento:', error instanceof Error ? error.message : error)
        return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
    }
}
