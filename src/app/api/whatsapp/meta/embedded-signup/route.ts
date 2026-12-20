export const dynamic = 'force-dynamic'
/**
 * Conexão fácil da API Oficial (Cadastro Incorporado da Meta).
 * GET  → o botão "Conectar com o Facebook" está disponível? (id do app e da configuração, que são públicos)
 * POST → recebe o código e os ids da janela da Meta e deixa o número pronto no CRM.
 */
import crypto from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { encrypt } from '@/lib/crypto'
import {
    embeddedSignupSettings, cleanMetaId, exchangeCode, subscribeApp, registerNumber, requestCoexistenceSync,
    phoneInfo, randomPin, digitsOnly, friendlyMetaError,
} from '@/services/whatsapp/embedded-signup'

export async function GET() {
    const supabase = await createSupabaseServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Não autenticado' }, { status: 401 })
    const settings = embeddedSignupSettings()
    return NextResponse.json(settings ? { enabled: true, ...settings } : { enabled: false })
}

export async function POST(request: NextRequest) {
    const supabase = await createSupabaseServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Não autenticado' }, { status: 401 })

    const settings = embeddedSignupSettings()
    const appSecret = (process.env.META_APP_SECRET || '').trim()
    if (!settings || !appSecret) return NextResponse.json({ error: 'A conexão fácil ainda não está ligada.' }, { status: 503 })

    let body: Record<string, unknown>
    try { body = await request.json() } catch { return NextResponse.json({ error: 'Pedido inválido' }, { status: 400 }) }
    const code = typeof body.code === 'string' ? body.code.trim() : ''
    const wabaId = cleanMetaId(body.waba_id)
    const phoneNumberId = cleanMetaId(body.phone_number_id)
    const businessId = cleanMetaId(body.business_id)
    const coexistence = body.coexistence === true
    if (!code || !wabaId || !phoneNumberId) {
        return NextResponse.json({ error: 'A Meta não mandou todos os dados. Clique em "Conectar" de novo e vá até o fim.' }, { status: 400 })
    }

    // O mesmo número não pode ficar em duas contas do CRM.
    const { data: taken } = await supabase.from('whatsapp_instances').select('id, user_id')
        .eq('provider_type', 'META').contains('meta_config', { phone_number_id: phoneNumberId }).neq('user_id', user.id).limit(1)
    if (taken?.length) return NextResponse.json({ error: 'Esse número já está conectado em outra conta do CodControl.' }, { status: 409 })

    // 1. Código → token da empresa do cliente
    let token: string
    try {
        token = await exchangeCode(code, settings.appId, appSecret)
    } catch (e) {
        console.warn('[EMBEDDED_SIGNUP] Falha ao trocar o código:', e instanceof Error ? e.message : e)
        return NextResponse.json({ error: friendlyMetaError('token', e) }, { status: 400 })
    }

    // 2. Nosso aplicativo passa a receber as mensagens dessa conta
    try {
        await subscribeApp(wabaId, token)
    } catch (e) {
        console.warn('[EMBEDDED_SIGNUP] Falha ao assinar a conta:', e instanceof Error ? e.message : e)
        return NextResponse.json({ error: friendlyMetaError('assinar', e) }, { status: 502 })
    }

    // 3. Número novo: registra com PIN. Coexistência: o número já está no app; só pede contatos e histórico.
    let pin: string | null = null
    let syncWarnings: string[] = []
    if (coexistence) {
        syncWarnings = await requestCoexistenceSync(phoneNumberId, token)
        if (syncWarnings.length) console.warn('[EMBEDDED_SIGNUP] Sincronização do app com avisos:', syncWarnings.join(' | '))
    } else {
        pin = randomPin(() => crypto.randomInt(0, 10) / 10)
        try {
            await registerNumber(phoneNumberId, pin, token)
        } catch (e) {
            console.warn('[EMBEDDED_SIGNUP] Falha ao registrar o número:', e instanceof Error ? e.message : e)
            return NextResponse.json({ error: friendlyMetaError('registrar', e) }, { status: 502 })
        }
    }

    const info = await phoneInfo(phoneNumberId, token)

    // 4. Salva no CRM (token e PIN guardados criptografados; a chave secreta é a do aplicativo do CodControl)
    const metaConfig = {
        waba_id: wabaId,
        phone_number_id: phoneNumberId,
        business_id: businessId,
        verify_token: crypto.randomBytes(16).toString('hex'),
        onboarding: 'embedded',
        coexistence,
        ...(pin ? { pin_encrypted: encrypt(pin) } : {}),
        verified_name: info.verified_name,
    }
    const row = {
        meta_config: metaConfig,
        meta_access_token_encrypted: encrypt(token),
        meta_app_secret_encrypted: null,
        meta_status: 'verified',
        status: 'connected',
        meta_last_error: null,
        phone_number: digitsOnly(info.display_phone_number),
        updated_at: new Date().toISOString(),
    }

    const { data: existing } = await supabase.from('whatsapp_instances').select('id')
        .eq('provider_type', 'META').eq('user_id', user.id).limit(1).maybeSingle()
    const { error: saveErr } = existing
        ? await supabase.from('whatsapp_instances').update(row).eq('id', existing.id)
        : await supabase.from('whatsapp_instances').insert({
            ...row,
            user_id: user.id,
            provider_type: 'META',
            instance_name: `meta_${user.id.substring(0, 8)}`,
            display_name: info.verified_name ? `${info.verified_name} (API Oficial)` : 'WhatsApp API Oficial',
        })
    if (saveErr) {
        console.error('[EMBEDDED_SIGNUP] Erro ao salvar:', saveErr.message)
        return NextResponse.json({ error: 'Conectou na Meta, mas não consegui salvar no CRM. Tente de novo.' }, { status: 500 })
    }

    console.log(`[EMBEDDED_SIGNUP] Número conectado | usuário=${user.id} | coexistência=${coexistence}`)
    return NextResponse.json({
        success: true,
        phone: info.display_phone_number,
        name: info.verified_name,
        coexistence,
        warning: syncWarnings.length ? 'O número conectou, mas a Meta ainda não mandou os contatos e o histórico do app. Isso pode levar algumas horas.' : null,
    })
}
