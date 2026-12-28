export const dynamic = 'force-dynamic'
import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { getSupabaseAdmin } from '@/lib/supabase-admin'
import { resolveAccount } from '@/services/team/account'
import { sendMetaCapiEvent } from '@/lib/capi'
import { sendPurchaseToMeta } from '@/services/ads/meta-ads'
import { randomUUID } from 'crypto'

export async function POST(req: NextRequest) {
    try {
        const supabase = await createSupabaseServerClient()
        const { data: { user }, error: authError } = await supabase.auth.getUser()
        if (authError || !user) {
            return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
        }
        // Atendente não tem permissão direta no banco: grava pelo servidor, só na conta do dono
        const account = await resolveAccount(user.id)
        const db = account.member ? getSupabaseAdmin() : supabase
        const ownerId = account.accountId

        const {
            contactId,
            conversationId,
            productName,
            campaignId,
            value,
            currency = 'BRL',
            paymentMethod,
            status = 'confirmed',
            sendToFacebook = false,
        } = await req.json()

        if (!contactId || !productName || value == null || !paymentMethod) {
            return NextResponse.json({ error: 'Campos obrigatórios: contactId, productName, value, paymentMethod' }, { status: 400 })
        }

        // 1) Load contact info for CAPI user data
        const { data: contact, error: contactError } = await db
            .from('contacts')
            .select('id, name, push_name, phone, whatsapp_id')
            .eq('id', contactId)
            .eq('user_id', ownerId)
            .single()

        if (contactError || !contact) {
            if (contactError) {
                console.error('[close-sale] Database error loading contact:', contactError)
            }
            return NextResponse.json({ error: 'Contato não encontrado' }, { status: 404 })
        }

        // 2) Generate unique event_id for deduplication
        const eventId = `sale_${randomUUID()}`

        // 3) Save sale record (targets 'crm_sales' to prevent conflicts)
        const { data: saleData, error: saleError } = await db
            .from('crm_sales')
            .insert({
                user_id: ownerId,
                contact_id: contactId,
                conversation_id: conversationId || null,
                campaign_id: campaignId || null,
                product_name: productName,
                value: parseFloat(value),
                currency,
                payment_method: paymentMethod,
                status,
                event_id: eventId,
            })
            .select()
            .single()

        if (saleError) throw saleError

        // 4) Update contact tag to COMPRADOR and status to customer
        const { error: updateError } = await db
            .from('contacts')
            .update({
                ai_tag: 'COMPRADOR',
                status: 'customer',
                updated_at: new Date().toISOString(),
            })
            .eq('id', contactId)
            .eq('user_id', ownerId)

        if (updateError) {
            console.warn('[close-sale] Warning: could not update contact tag:', updateError)
        }

        let capiResult: { success: boolean } | null = null

        // 5a) Aviso de venda do "Lucro por anúncio" (o mesmo das vendas da IA):
        //     cliente que veio de anúncio → Meta sabe qual anúncio vendeu.
        let newFlow: 'sent' | 'skipped' | 'failed' = 'skipped'
        if (sendToFacebook) {
            newFlow = await sendPurchaseToMeta({
                userId: ownerId,
                orderId: saleData.id,
                saleId: saleData.id,
                eventId,
                contactId,
                conversationId: conversationId || null,
                value: parseFloat(value),
                productName,
                trigger: 'manual',
            })
            if (newFlow !== 'skipped') capiResult = { success: newFlow === 'sent' }
        }

        // 5b) Jeito antigo (menu "Pixel & Conversões"), só se o novo não mandou nada
        if (sendToFacebook && newFlow === 'skipped') {
            const { data: pixelSettings } = await db
                .from('facebook_tracking_settings')
                .select('*')
                .eq('user_id', ownerId)
                .eq('is_active', true)
                .maybeSingle()

            if (pixelSettings) {
                const ipHeader = req.headers.get('x-forwarded-for') || req.headers.get('x-real-ip') || null
                const userAgent = req.headers.get('user-agent') || null

                capiResult = await sendMetaCapiEvent({
                    userId: ownerId,
                    pixelId: pixelSettings.pixel_id,
                    capiTokenEncrypted: pixelSettings.capi_token_encrypted,
                    testEventCode: pixelSettings.test_event_code,
                    eventName: 'Purchase',
                    eventId,
                    contactId,
                    conversationId: conversationId || null,
                    saleId: saleData.id,
                    user: {
                        phone: contact.phone,
                        name: contact.name || contact.push_name,
                        email: null,
                        ipAddress: ipHeader,
                        userAgent,
                    },
                    custom: {
                        value: parseFloat(value),
                        productName,
                        currency,
                    },
                })
            } else {
                // Log pending event (no pixel configured)
                await db.from('conversion_events').insert({
                    user_id: ownerId,
                    sale_id: saleData.id,
                    contact_id: contactId,
                    conversation_id: conversationId || null,
                    event_name: 'Purchase',
                    event_id: eventId,
                    status: 'pending',
                    error_message: 'Pixel não configurado ou inativo',
                })
            }
        }

        return NextResponse.json({
            success: true,
            sale: saleData,
            capi: capiResult,
            sentToFacebook: sendToFacebook && !!capiResult,
            facebookSuccess: capiResult?.success ?? false,
        })
    } catch (error: any) {
        console.error('[close-sale] Error:', error)
        return NextResponse.json({ error: error.message || 'Erro ao registrar venda' }, { status: 500 })
    }
}
