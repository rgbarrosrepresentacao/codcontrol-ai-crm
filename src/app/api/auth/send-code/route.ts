import { NextRequest, NextResponse } from 'next/server'
import { getSupabaseAdmin } from '@/lib/supabase-admin'
import { MetaProvider } from '@/services/whatsapp/MetaProvider'
import { decrypt } from '@/lib/crypto'
import { GRAPH_API_BASE } from '@/lib/meta-graph'

export const dynamic = 'force-dynamic'

// Rate limit simples: 60 segundos entre tentativas por número
const rateLimitMap = new Map<string, number>()

function generateCode(): string {
    return Math.floor(100000 + Math.random() * 900000).toString()
}

function formatWhatsApp(raw: string): string {
    // Remove tudo que não for número
    const digits = raw.replace(/\D/g, '')
    // Se não começar com 55 (Brasil), adiciona
    if (!digits.startsWith('55')) {
        return '55' + digits
    }
    return digits
}

/**
 * Monta dinamicamente a estrutura de parâmetros para a Meta API baseando-se nos componentes reais do template
 */
function buildTemplateComponents(components: any[], code: string): any[] {
    const payloadComponents: any[] = []

    for (const comp of components || []) {
        const type = (comp.type || '').toLowerCase()
        const text = comp.text || ''
        const matches = text.match(/\{\{(\d+)\}\}/g) || []

        if (type === 'header') {
            if (matches.length > 0) {
                payloadComponents.push({
                    type: 'header',
                    parameters: matches.map(() => ({ type: 'text', text: 'CodControl AI CRM' }))
                })
            }
        } else if (type === 'body') {
            if (matches.length > 0) {
                payloadComponents.push({
                    type: 'body',
                    parameters: matches.map((_: any, i: number) => ({
                        type: 'text',
                        text: i === 0 ? code : 'Cliente'
                    }))
                })
            }
        } else if (type === 'button') {
            if (comp.sub_type === 'url' && matches.length > 0) {
                payloadComponents.push({
                    type: 'button',
                    sub_type: 'url',
                    index: String(comp.index || '0'),
                    parameters: [{ type: 'text', text: code }]
                })
            }
        }
    }

    // Fallback se o template não teve componentes dinâmicos mapeados
    if (payloadComponents.length === 0) {
        payloadComponents.push({
            type: 'body',
            parameters: [{ type: 'text', text: code }]
        })
    }

    return payloadComponents
}

export async function POST(req: NextRequest) {
    const supabase = getSupabaseAdmin()

    try {
        const body = await req.json()
        const { whatsapp, email, name } = body

        if (!whatsapp || !email) {
            return NextResponse.json({ error: 'WhatsApp e email são obrigatórios.' }, { status: 400 })
        }

        const formattedWA = formatWhatsApp(whatsapp)

        // ─── RATE LIMIT (60 segundos) ─────────────────────────────────────────
        const lastSent = rateLimitMap.get(formattedWA)
        const now = Date.now()
        if (lastSent && now - lastSent < 60000) {
            const remaining = Math.ceil((60000 - (now - lastSent)) / 1000)
            return NextResponse.json(
                { error: `Aguarde ${remaining} segundos para solicitar um novo código.` },
                { status: 429 }
            )
        }

        // ─── VERIFICAR SE NÚMERO JÁ USOU TRIAL ───────────────────────────────
        const { data: existingProfile } = await supabase
            .from('profiles')
            .select('id, stripe_subscription_status, whatsapp')
            .eq('whatsapp', formattedWA)
            .single()

        if (existingProfile) {
            const status = existingProfile.stripe_subscription_status
            const isTrialOrActive = ['trialing', 'active', 'paid', 'approved'].includes(status || '')
            if (isTrialOrActive) {
                return NextResponse.json(
                    { error: 'Este número de WhatsApp já está associado a uma conta.' },
                    { status: 409 }
                )
            }
        }

        // ─── GERAR CÓDIGO ─────────────────────────────────────────────────────
        const code = generateCode()
        const expiresAt = new Date(Date.now() + 10 * 60 * 1000) // 10 minutos

        // Invalidar códigos anteriores para esse número
        await supabase
            .from('activation_codes')
            .update({ used: true })
            .eq('whatsapp', formattedWA)
            .eq('used', false)

        // Salvar novo código
        const { error: insertError } = await supabase.from('activation_codes').insert({
            whatsapp: formattedWA,
            code,
            expires_at: expiresAt.toISOString(),
            email: email.toLowerCase().trim(),
            used: false
        })

        if (insertError) {
            console.error('[SEND_CODE] Erro ao salvar código:', insertError.message)
            return NextResponse.json({ error: 'Erro interno ao gerar código.' }, { status: 500 })
        }

        console.log(`[OTP_SEND_START_META_ONLY] whatsapp=${formattedWA}`)

        // ─── 100% META API OFICIAL DO WHATSAPP ─────────────────────────────────
        const { data: metaInstance } = await supabase
            .from('whatsapp_instances')
            .select('*')
            .eq('provider_type', 'META')
            .order('updated_at', { ascending: false })
            .limit(1)
            .maybeSingle()

        if (!metaInstance || !metaInstance.meta_access_token_encrypted || !metaInstance.meta_config) {
            console.error('[OTP_SEND_META_FAILED] Instância da Meta API Oficial não configurada ou sem token.')
            return NextResponse.json({ error: 'Serviço de verificação por WhatsApp desativado no momento.' }, { status: 503 })
        }

        try {
            const provider = new MetaProvider(
                metaInstance.meta_config as any,
                metaInstance.meta_access_token_encrypted
            )

            let templateName = process.env.META_OTP_TEMPLATE_NAME
            let templateLanguage = 'pt_BR'
            let templateComponents: any[] = []

            if (!templateName) {
                // 1. Tentar achar um template aprovado na tabela whatsapp_templates
                const { data: dbTemplate } = await supabase
                    .from('whatsapp_templates')
                    .select('name, language, components')
                    .or('category.eq.authentication,category.eq.utility,name.ilike.%codigo%,name.ilike.%otp%')
                    .eq('status', 'APPROVED')
                    .limit(1)
                    .maybeSingle()

                if (dbTemplate?.name) {
                    templateName = dbTemplate.name
                    templateLanguage = dbTemplate.language || 'pt_BR'
                    templateComponents = dbTemplate.components || []
                } else {
                    // 2. Se não houver no banco local, consultar a Graph API da Meta diretamente
                    try {
                        const rawToken = decrypt(metaInstance.meta_access_token_encrypted)
                        const wabaId = (metaInstance.meta_config as any)?.waba_id
                        if (rawToken && wabaId) {
                            console.log(`[OTP_SEND_META] Sincronizando templates diretamente da Meta Graph API para WABA ${wabaId}...`)
                            const metaTplRes = await fetch(
                                `${GRAPH_API_BASE}/${wabaId}/message_templates?limit=100&access_token=${rawToken}`
                            )
                            if (metaTplRes.ok) {
                                const metaTplData = await metaTplRes.json()
                                const approvedList = (metaTplData.data || []).filter((t: any) => t.status === 'APPROVED')
                                if (approvedList.length > 0) {
                                    // Sincronizar no banco para envios futuros
                                    const upsertPayload = approvedList.map((t: any) => ({
                                        user_id: metaInstance.user_id,
                                        meta_template_id: t.id,
                                        name: t.name,
                                        category: t.category?.toLowerCase() || 'utility',
                                        status: t.status || 'APPROVED',
                                        language: t.language || 'pt_BR',
                                        components: t.components || [],
                                        updated_at: new Date().toISOString()
                                    }))
                                    await supabase.from('whatsapp_templates').upsert(upsertPayload, { onConflict: 'user_id,name,language' })

                                    // Escolher preferencialmente template de Autenticação/Utilitário ou o primeiro aprovado
                                    const chosen = approvedList.find((t: any) => ['AUTHENTICATION', 'UTILITY'].includes(t.category?.toUpperCase())) || approvedList[0]
                                    templateName = chosen.name
                                    templateLanguage = chosen.language || 'pt_BR'
                                    templateComponents = chosen.components || []
                                    console.log(`[OTP_SEND_META] Template aprovado encontrado na Meta: "${templateName}" (${templateLanguage})`)
                                }
                            }
                        }
                    } catch (syncErr: any) {
                        console.error('[OTP_SEND_META] Exceção na busca de templates Meta:', syncErr.message)
                    }
                }
            }

            // Se houver nome de template, disparar template com componentes formatados dinamicamente
            if (templateName) {
                const formattedComponents = buildTemplateComponents(templateComponents, code)
                console.log(`[OTP_SEND_META] Disparando template "${templateName}" com componentes:`, JSON.stringify(formattedComponents))

                const res = await provider.sendTemplate(
                    formattedWA,
                    templateName,
                    templateLanguage,
                    formattedComponents
                )

                // Salvar log na tabela meta_message_logs
                try {
                    await supabase.from('meta_message_logs').insert({
                        user_id: metaInstance.user_id,
                        template_name: templateName,
                        category: 'authentication',
                        recipient_phone: formattedWA,
                        message_id: res.message_id || null,
                        status: res.success ? 'sent' : 'failed',
                        error_code: res.error ? 'META_OTP_ERROR' : null,
                        error_message: res.error || null,
                        cost_estimated: 0.09
                    })
                } catch (logErr) {
                    console.error('[OTP_SEND_META] Erro ao salvar log:', logErr)
                }

                if (res.success) {
                    rateLimitMap.set(formattedWA, Date.now())
                    console.log(`[OTP_SEND_META_SUCCESS] Template "${templateName}" enviado com sucesso! MessageId: ${res.message_id}`)
                    return NextResponse.json({ success: true, message: 'Código enviado com sucesso via WhatsApp Oficial Meta!' })
                } else {
                    console.error(`[OTP_SEND_META_FAILED] Falha ao enviar template "${templateName}":`, res.error)
                    return NextResponse.json({ error: `Falha no envio via WhatsApp Oficial: ${res.error}` }, { status: 502 })
                }
            } else {
                console.warn(`[OTP_SEND_META] Nenhum template aprovado encontrado para envio out-of-session.`)
                return NextResponse.json({ 
                    error: 'Nenhum template de mensagem aprovado foi encontrado na sua conta da Meta API Oficial.' 
                }, { status: 400 })
            }
        } catch (err: any) {
            console.error('[OTP_SEND_META_EXCEPT]', err)
            return NextResponse.json({ error: 'Erro de comunicação com a API Oficial do WhatsApp.' }, { status: 500 })
        }

    } catch (err: any) {
        console.error('[SEND_CODE] Erro fatal:', err)
        return NextResponse.json({ error: 'Erro interno do servidor.' }, { status: 500 })
    }
}




