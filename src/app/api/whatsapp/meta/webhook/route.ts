export const dynamic = 'force-dynamic'
/**
 * Webhook da API Oficial da Meta — WhatsApp API Oficial (Admin Only)
 *
 * GET  → Validação do webhook (hub.verify_token + hub.challenge)
 * POST → Mensagens recebidas (texto, áudio, foto, localização, documento, botão) viram jobs
 *        no formato da Evolution; confirmações de entrega atualizam o status das mensagens.
 */
import { NextRequest, NextResponse } from 'next/server'
import crypto, { createHmac } from 'crypto'
import { getSupabaseAdmin } from '@/lib/supabase-admin'
import { decrypt } from '@/lib/crypto'
import { safeEqual } from '@/services/whatsapp/rules'
import { GRAPH_API_BASE } from '@/lib/meta-graph'
import {
    buildEvolutionLikeMessage, isStaleMetaMessage, metaMediaToDownload, metaStatusUpdate,
    type MetaInbound, type MetaStatus,
} from '@/services/whatsapp/meta-normalize'

interface MetaWebhookPayload {
    entry?: {
        id?: string
        changes?: {
            value?: {
                metadata?: { phone_number_id?: string }
                statuses?: MetaStatus[]
                messages?: MetaInbound[]
                contacts?: { wa_id?: string; profile?: { name?: string } }[]
            }
        }[]
    }[]
}

// ─── GET: Validação do Webhook pela Meta ──────────────────────────────────────
export async function GET(request: NextRequest) {
    const { searchParams } = new URL(request.url)

    const mode      = searchParams.get('hub.mode')
    const token     = searchParams.get('hub.verify_token')
    const challenge = searchParams.get('hub.challenge')

    // O código de verificação não vai para o registro do sistema.
    console.log(`[Meta Webhook] Recebendo validação: mode=${mode}`)

    if (mode === 'subscribe' && token && challenge) {
        const supabase = getSupabaseAdmin()

        const { data: instances, error } = await supabase
            .from('whatsapp_instances')
            .select('meta_config')
            .eq('provider_type', 'META')

        if (error) {
            console.error('[Meta Webhook] Erro ao buscar instâncias no DB:', error)
            return new Response('Internal Error', { status: 500 })
        }

        // Conexão fácil: o webhook é do aplicativo do CodControl, com o código META_WEBHOOK_VERIFY_TOKEN.
        const platformToken = (process.env.META_WEBHOOK_VERIFY_TOKEN || '').trim()
        const isValid = (!!platformToken && safeEqual(platformToken, token))
            || instances?.some(inst => safeEqual((inst.meta_config as { verify_token?: string } | null)?.verify_token, token))

        if (isValid) {
            console.log('[Meta Webhook] Validação bem-sucedida.')
            return new Response(challenge, {
                status: 200,
                headers: { 'Content-Type': 'text/plain' }
            })
        }

        console.warn('[Meta Webhook] Código de verificação não confere com nenhum número cadastrado.')
    }

    return new Response('Forbidden', { status: 403 })
}

/** Baixa uma mídia da Meta e guarda no Storage. Devolve o endereço público ou '' se falhar. */
async function downloadMetaMedia(mediaId: string, accessToken: string, folder: string, instanceName: string): Promise<string> {
    const supabaseAdmin = getSupabaseAdmin()
    const c1 = new AbortController()
    const t1 = setTimeout(() => c1.abort(), 5000)
    try {
        const infoRes = await fetch(`${GRAPH_API_BASE}/${mediaId}`, {
            headers: { 'Authorization': `Bearer ${accessToken}` },
            signal: c1.signal,
        })
        const info = await infoRes.json()
        if (!infoRes.ok || !info.url) {
            console.error('[Meta Webhook] Falha ao obter URL de mídia da Meta:', info?.error?.message)
            return ''
        }
        const c2 = new AbortController()
        const t2 = setTimeout(() => c2.abort(), 10000)
        try {
            const fileRes = await fetch(info.url, { headers: { 'Authorization': `Bearer ${accessToken}` }, signal: c2.signal })
            if (!fileRes.ok) {
                console.error('[Meta Webhook] Falha ao baixar mídia da Meta')
                return ''
            }
            const buffer = Buffer.from(await fileRes.arrayBuffer())
            const mime = (info.mime_type as string | undefined)?.split(';')[0] || 'application/octet-stream'
            const ext = mime.split('/')[1] || 'bin'
            const fileName = `${folder}/${instanceName}/${crypto.randomUUID()}.${ext}`
            const { error: upErr } = await supabaseAdmin.storage.from('chat-media').upload(fileName, buffer, { contentType: mime })
            if (upErr) {
                console.error('[Meta Webhook] Erro no upload para o Storage:', upErr)
                return ''
            }
            return supabaseAdmin.storage.from('chat-media').getPublicUrl(fileName).data.publicUrl
        } finally {
            clearTimeout(t2)
        }
    } catch (err: unknown) {
        const name = err instanceof Error ? err.name : ''
        console.error(name === 'AbortError' ? '[Meta Webhook] ⏱️ Tempo esgotado ao baixar mídia da Meta' : '[Meta Webhook] Erro ao baixar mídia:', err instanceof Error ? err.message : err)
        return ''
    } finally {
        clearTimeout(t1)
    }
}

// ─── POST: Recebimento de Mensagens ──────────────────────────────────────────
export async function POST(request: NextRequest) {
    const rawBody = await request.text()
    const signature = request.headers.get('x-hub-signature-256')

    let payload: MetaWebhookPayload
    try {
        payload = JSON.parse(rawBody)
    } catch {
        return NextResponse.json({ error: 'Payload inválido' }, { status: 400 })
    }

    // 1. Identifica a instância pelo WABA ID para buscar o App Secret
    const wabaId = payload?.entry?.[0]?.id

    if (!wabaId) {
        console.error('[Meta Webhook] WABA ID não encontrado no payload')
        return NextResponse.json({ error: 'WABA ID missing' }, { status: 400 })
    }

    const supabaseAdmin = getSupabaseAdmin()

    const { data: instance, error: dbError } = await supabaseAdmin
        .from('whatsapp_instances')
        .select('instance_name, meta_app_secret_encrypted, meta_access_token_encrypted')
        .eq('provider_type', 'META')
        .filter('meta_config->>waba_id', 'eq', wabaId)
        .maybeSingle()

    if (dbError) {
        console.error('[Meta Webhook] Erro ao buscar a instância:', dbError.message)
        return NextResponse.json({ error: 'Internal error' }, { status: 500 })
    }
    // Número conectado pela conexão fácil: a chave secreta é a do aplicativo do CodControl.
    const platformSecret = (process.env.META_APP_SECRET || '').trim()
    if (!instance || (!instance.meta_app_secret_encrypted && !platformSecret)) {
        // Responde 200 para a Meta parar de reenviar: sem cadastro não há como responder,
        // e os reenvios fariam a IA responder mensagens de dias atrás depois do cadastro.
        console.warn(`[Meta Webhook] Conta do WhatsApp ${wabaId} não cadastrada no CRM. Aviso ignorado (cadastre o número em Admin → Meta API).`)
        return NextResponse.json({ status: 'ignored', reason: 'instance_not_configured' })
    }

    // 2. Validação de segurança dinâmica: X-Hub-Signature-256
    try {
        const appSecret = instance.meta_app_secret_encrypted ? decrypt(instance.meta_app_secret_encrypted) : platformSecret

        // P0.2: a Meta sempre assina os webhooks quando há App Secret.
        if (!signature) {
            console.error('[Meta Webhook] Requisição sem X-Hub-Signature-256. Rejeitada.')
            return NextResponse.json({ error: 'Assinatura ausente' }, { status: 401 })
        }
        const expectedSig = 'sha256=' + createHmac('sha256', appSecret).update(rawBody).digest('hex')
        if (!safeEqual(signature, expectedSig)) {
            console.error('[Meta Webhook] Assinatura inválida! Possível spoofing.')
            return NextResponse.json({ error: 'Assinatura inválida' }, { status: 401 })
        }
    } catch (decryptError) {
        console.error('[Meta Webhook] Erro ao descriptografar App Secret:', decryptError)
        return NextResponse.json({ error: 'Internal security error' }, { status: 500 })
    }

    // 3. Percorre todos os avisos (a Meta pode mandar vários juntos)
    try {
        let accessToken: string | null = null
        const getToken = () => {
            if (accessToken === null) {
                try { accessToken = instance.meta_access_token_encrypted ? decrypt(instance.meta_access_token_encrypted) : '' } catch { accessToken = '' }
            }
            return accessToken
        }
        let jobsCreated = 0
        // Mensagem que não entrou na fila: no fim responde 500 para a Meta reenviar o aviso.
        // O que já entrou não duplica no reenvio (a fila recusa o mesmo código de mensagem).
        let saveFailed = false

        for (const entry of payload?.entry || []) {
            if (entry?.id !== wabaId) {
                console.warn(`[Meta Webhook] Aviso de outra conta (${entry?.id}) no mesmo envio. Ignorado.`)
                continue
            }
            for (const change of entry?.changes || []) {
                const value = change?.value
                if (!value) continue

                // Última mensagem recebida (aparece na tela da Meta API)
                const phoneNumberId = value?.metadata?.phone_number_id
                if (phoneNumberId) {
                    await supabaseAdmin
                        .from('whatsapp_instances')
                        .update({ meta_last_webhook_at: new Date().toISOString() })
                        .eq('provider_type', 'META')
                        .contains('meta_config', { phone_number_id: phoneNumberId })
                }

                // 3a. Confirmações de entrega: entregue / lida / falhou
                for (const st of value.statuses || []) {
                    const upd = st?.id ? metaStatusUpdate(st) : null
                    if (!upd) continue
                    const { data: changed } = await supabaseAdmin
                        .from('messages')
                        .update({ status: upd.status })
                        .eq('message_id', st.id as string)
                        .in('status', upd.from)
                        .select('id')
                    if (upd.status === 'failed') {
                        console.error(`[META_SEND_FAILED] A Meta não entregou a mensagem ${st.id}: ${upd.reason}${changed?.length ? ' (marcada como "falhou" no CRM)' : ''}`)
                    }
                }

                // 3b. Mensagens da cliente
                for (const message of value.messages || []) {
                    if (isStaleMetaMessage(message.timestamp)) {
                        console.warn(`[Meta Webhook] Mensagem com mais de 24 h (reenvio atrasado da Meta). Não respondida. MsgID: ${message.id}`)
                        continue
                    }

                    let publicUrl = ''
                    const media = metaMediaToDownload(message)
                    if (media) {
                        const token = getToken()
                        if (token) {
                            publicUrl = await downloadMetaMedia(media.id, token, media.kind === 'audio' ? 'received-audios' : 'received-images', instance.instance_name)
                        } else {
                            console.warn('[Meta Webhook] ⚠️ Mídia sem token de acesso. Download ignorado.')
                        }
                    }

                    const normalized = buildEvolutionLikeMessage(message, publicUrl)
                    if (!normalized) {
                        console.log(`[Meta Webhook] Tipo de mensagem ignorado: ${message.type}`)
                        continue
                    }

                    // ── C2: Fallback obrigatório para provider_event_id ──
                    // Só com o que vem da Meta (sem a hora do servidor): no reenvio o código sai igual.
                    let providerEventId = message.id
                    if (!providerEventId) {
                        const rawString = `meta:${instance.instance_name}:messages.upsert:${message.from || ''}:${crypto.createHash('sha256').update(JSON.stringify(message)).digest('hex')}`
                        providerEventId = `FALLBACK_${crypto.createHash('sha256').update(rawString).digest('hex')}`
                        console.log(`[Meta Webhook] provider_event_id ausente. Gerado hash de fallback: ${providerEventId}`)
                    }

                    const remoteJid = `${message.from}@s.whatsapp.net`
                    const pushName = value.contacts?.find(c => c?.wa_id === message.from)?.profile?.name
                        || value?.contacts?.[0]?.profile?.name
                        || message.from

                    const syntheticBody = {
                        event: 'messages.upsert',
                        instance: instance.instance_name,
                        provider: 'meta',
                        metaAudioUrl: media?.kind === 'audio' ? publicUrl || undefined : undefined,
                        metaMediaUrl: media?.kind === 'image' ? publicUrl || undefined : undefined,
                        data: {
                            key: {
                                fromMe: false,
                                remoteJid,
                                id: providerEventId,
                            },
                            message: normalized,
                            pushName,
                            // Click-to-WhatsApp: a Meta envia o anúncio de origem em message.referral.
                            ...(message.referral ? { referral: message.referral } : {}),
                        },
                    }

                    const correlationId = crypto.randomUUID()
                    const { error: insertError } = await supabaseAdmin
                        .from('webhook_jobs')
                        .insert({
                            correlation_id: correlationId,
                            provider: 'meta',
                            instance_name: instance.instance_name,
                            event_type: 'messages.upsert',
                            provider_event_id: providerEventId,
                            payload: syntheticBody,
                            status: 'pending'
                        })

                    if (insertError) {
                        if (insertError.code === '23505') {
                            console.log(`[WEBHOOK_DEDUP] [${correlationId}] Evento duplicado ignorado. MsgID: ${providerEventId}`)
                        } else {
                            saveFailed = true
                            console.error(`[WEBHOOK_JOB_FAILED_CREATE] [${correlationId}] Erro ao registrar job no DB:`, insertError)
                        }
                    } else {
                        jobsCreated++
                        console.log(`[WEBHOOK_JOB_CREATED] [${correlationId}] Job registrado (Meta, ${message.type}). MsgID: ${providerEventId}`)
                    }
                }
            }
        }

        if (jobsCreated > 0) {
            // Dispara a fila na hora (mesmo container, igual ao cron.mjs).
            const origin = `http://127.0.0.1:${process.env.PORT || 3000}`
            fetch(`${origin}/api/cron/webhook-jobs`, {
                headers: { 'Authorization': `Bearer ${process.env.CRON_SECRET}` }
            }).catch(err => {
                console.error('[WEBHOOK_TRIGGER_CRON_FAILED] Failed to trigger cron in background:', err.message)
            })
        }

        if (saveFailed) return NextResponse.json({ error: 'Erro ao gravar a mensagem' }, { status: 500 })
        return NextResponse.json({ status: 'ok' })
    } catch (error) {
        const msg = error instanceof Error ? error.message : 'Erro interno'
        console.error('[Meta Webhook] Erro no processamento:', msg)
        return NextResponse.json({ error: msg }, { status: 500 })
    }
}
