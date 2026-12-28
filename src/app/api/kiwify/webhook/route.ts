import { NextRequest, NextResponse } from 'next/server'
import { getSupabaseAdmin } from '@/lib/supabase-admin'
import crypto from 'crypto'
import { SUBSCRIPTION_CONSTANTS } from '@/lib/constants'
import { classifyKiwifyPurchase, hasSubscription, amountInReais } from '@/lib/kiwify-plan'
import { creditFromPurchase } from '@/services/ai-credits/wallet'
import { alertSourceCodeSale, sendToAdmin } from '@/services/signup/source-code-sale'
import { welcomePaidBuyer } from '@/services/signup/paid-signup'
import { alertPaidAccount } from '@/services/signup/signup-alert'
import { MEMBER_STATUS } from '@/services/team/team'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
    const supabase = getSupabaseAdmin()
    try {
        console.log('[KIWIFY_WEBHOOK] Incoming request received...')
        const rawBody = await req.text()
        const body = JSON.parse(rawBody)

        // ─── EXTRAÇÃO DE DADOS BÁSICOS ────────────────────────────────────────
        const email_raw = 
            body.Customer?.email || body.customer?.email ||
            body.email || body.Subscription?.customer?.email || ''
        const email = email_raw.toLowerCase().trim()
        const eventType = (body.webhook_event_type || body.status || 'unknown').toLowerCase()

        // ─── VALIDAÇÃO DE ASSINATURA (MODO ATIVO) ────────────────────────────
        const signature = req.nextUrl.searchParams.get('signature')
        let validSignature = false

        let currentLogId: string | null = null

        if (!process.env.KIWIFY_WEBHOOK_SECRET) {
            console.error('[KIWIFY_WEBHOOK] 🚫 KIWIFY_WEBHOOK_SECRET não configurado no ambiente. Bloqueando acesso por segurança.')
            return NextResponse.json({ error: 'Server misconfiguration' }, { status: 500 })
        }

        // Calcula a assinatura esperada (HMAC SHA1 do body bruto)
        const expectedSignature = signature
            ? crypto
                  .createHmac('sha1', process.env.KIWIFY_WEBHOOK_SECRET)
                  .update(rawBody)
                  .digest('hex')
            : null

        validSignature = !!expectedSignature && signature === expectedSignature

        // ── LOG DE AUDITORIA (sempre salvo, inclusive em caso de rejeição) ─
        try {
            const { data: logData } = await supabase.from('webhook_logs').insert({
                provider: 'kiwify',
                payload: body,
                user_email: email,
                event_type: eventType,
                status: body.order_status || body.OrderStatus || body.status || 'unknown',
                valid_signature: validSignature
            }).select('id').single()
            
            currentLogId = logData?.id || null
        } catch (logErr) {
            console.error('[KIWIFY_WEBHOOK] Failed to save log:', logErr)
        }
        // ─────────────────────────────────────────────────────────────────

        if (!signature) {
            console.error('[KIWIFY_WEBHOOK] 🚫 BLOQUEADO — Request recebido sem assinatura.')
            return NextResponse.json({ error: 'Missing signature' }, { status: 401 })
        }

        if (!validSignature) {
            console.error('[KIWIFY_WEBHOOK] 🚫 BLOQUEADO — Assinatura inválida. Possível tentativa de fraude.')
            return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
        }

        console.log('[KIWIFY_WEBHOOK] ✅ Assinatura verificada e válida. Prosseguindo...')
        // ─────────────────────────────────────────────────────────────────────

        // ─── NORMALIZAÇÃO DO PAYLOAD ───────────────────────────────────────────
        const order_status  = body.order_status  || body.OrderStatus  || body.status || ''
        const product_id    = body.product_id    || body.ProductID    || ''
        const customer = body.Customer || body.customer || {}
        const subscription = body.Subscription || body.subscription || {}

        console.log(`[KIWIFY_WEBHOOK] Normalized → Status: "${order_status}" | Product: "${product_id}" | Email: "${email}"`)

        if (!email) {
            console.warn('[KIWIFY_WEBHOOK] No customer email found. Skipping.')
            return NextResponse.json({ received: true, info: 'No email found' })
        }

        // ─── IDEMPOTÊNCIA (TRAVA DE DUPLICIDADE) ─────────────────────────────
        const orderId = body.order_id || body.OrderID || ''
        if (orderId) {
            const query = supabase
                .from('webhook_logs')
                .select('id')
                .eq('provider', 'kiwify')
                .eq('status', order_status)
                .filter('payload->>order_id', 'eq', orderId)

            // Se acabamos de inserir um log, ignoramos ele na busca de duplicados
            if (currentLogId) {
                query.neq('id', currentLogId)
            }

            const { data: existingLog } = await query.limit(1).maybeSingle()

            if (existingLog) {
                console.log(`[KIWIFY_WEBHOOK] ⏩ Evento já processado anteriormente (ID: ${orderId}, Status: ${order_status}). Ignorando re-processamento.`)
                return NextResponse.json({ received: true, info: 'Already processed' })
            }
        }
        // ─────────────────────────────────────────────────────────────────────

        // ─── DETECÇÃO DO PLANO ─────────────────────────────────────────────────
        const amount =
            body.Commissions?.charge_amount ||
            subscription?.charges?.completed?.[0]?.amount ||
            body.order?.amount || body.payment?.amount || 0

        const productName =
            body.Product?.product_name || body.product_name || body.ProductName || ''

        const purchase = classifyKiwifyPurchase({
            hasSubscription: hasSubscription(body),
            productName,
            amount,
        })
        const planSlug = purchase.kind === 'assinatura' ? purchase.slug : ''
        console.log(`[KIWIFY_WEBHOOK] Compra: ${purchase.kind === 'assinatura' ? `assinatura (plano ${planSlug})` : purchase.kind === 'creditos' ? 'créditos de IA' : 'código do CodControl'}`)

        // ─── LÓGICA DE STATUS (REFORÇADA) ──────────────────────────────────────
        const subStatus = (subscription?.status || '').toLowerCase()

        // Prioridade 1: Cancelamento/Estorno (Bloqueio)
        const isCanceled = 
            ['canceled', 'cancelled', 'chargeback', 'refunded', 'past_due', 'inactive'].includes(order_status.toLowerCase()) ||
            ['canceled', 'cancelled', 'past_due', 'inactive'].includes(subStatus) ||
            eventType.includes('canceled') || 
            eventType.includes('refunded') || 
            eventType.includes('chargeback') ||
            eventType.includes('expired')

        // Prioridade 2: Aprovação/Renovação (Acesso)
        const isActive = 
            !isCanceled && (
                ['paid', 'completed', 'active', 'pago', 'aprovado', 'approved'].includes(order_status.toLowerCase()) ||
                ['active'].includes(subStatus) ||
                ['order_approved', 'payment_approved'].includes(eventType) || 
                eventType.includes('renewed')
            )

        const isPending = 
            ['waiting_payment', 'pending'].includes(order_status.toLowerCase()) || 
            eventType.includes('created')

        if (isPending && !isActive && !isCanceled) {
            console.log(`[KIWIFY_WEBHOOK] ⏳ Pending payment ignored for: ${email}`)
            return NextResponse.json({ received: true, info: 'Pending payment - ignored' })
        }

        if (eventType === 'abandoned') {
            console.log(`[KIWIFY_WEBHOOK] ℹ️ Abandoned checkout ignored for: ${email}`)
            return NextResponse.json({ received: true, info: 'Abandoned checkout - ignored' })
        }

        // ─── RECARGA DE CRÉDITOS DE IA: lança no saldo de quem comprou ──────────
        if (purchase.kind === 'creditos') {
            if (isActive || isCanceled) {
                const result = await creditFromPurchase(supabase, {
                    email, paidReais: amountInReais(amount), orderId: orderId || `sem-id:${email}:${Date.now()}`,
                    refund: isCanceled, productName,
                })
                console.log(`[KIWIFY_WEBHOOK] Créditos de IA (${isCanceled ? 'estorno' : 'recarga'}): ${result.ok ? `R$ ${result.creditedReais} lançado` : `não lançado (${result.reason})`}.`)
                if (!result.ok) {
                    await sendToAdmin(supabase, [
                        `⚠️ *Recarga de créditos de IA não lançada* (${result.reason === 'sem_conta' ? 'não achei conta com esse e-mail' : 'erro ao lançar'})`, '',
                        `👤 ${customer.full_name || customer.name || 'Não informado'}`, `📧 ${email}`, `📱 ${customer.mobile || customer.phone || '—'}`,
                        `💰 R$ ${amountInReais(amount).toFixed(2).replace('.', ',')} · pedido ${orderId || '—'}`, '',
                        'Confira e lance o crédito na conta certa.',
                    ].join('\n'))
                }
            }
            return NextResponse.json({ received: true, info: 'AI credits' })
        }

        // ─── VENDA DO CÓDIGO (pagamento único): só avisa o dono, não cria conta ─
        if (purchase.kind === 'codigo') {
            if (isActive || isCanceled) {
                const sent = await alertSourceCodeSale(supabase, isActive ? 'aprovada' : 'estornada', {
                    name: customer.full_name || customer.FullName || customer.name || '',
                    email,
                    phone: customer.mobile || customer.phone || '',
                }, amount)
                console.log(`[KIWIFY_WEBHOOK] Venda do código ${isActive ? 'aprovada' : 'estornada'} — aviso ao dono ${sent ? 'enviado' : 'NÃO enviado'}.`)
            }
            return NextResponse.json({ received: true, info: 'Source code sale' })
        }

        // ─── PROCESSAMENTO NO DB ───────────────────────────────────────────────
        const { data: existingUser } = await supabase
            .from('profiles').select('id, name, whatsapp, stripe_subscription_status').eq('email', email).single()

        // Atendente de equipe: só uma compra aprovada dele muda o acesso (vira conta própria).
        // Boleto gerado, estorno etc. não mexem no login de atendente.
        if (existingUser?.stripe_subscription_status === MEMBER_STATUS) {
            if (!isActive) return NextResponse.json({ received: true, info: 'Team member' })
            const { error: unlinkError } = await supabase.from('team_members').delete().eq('member_id', existingUser.id)
            if (unlinkError) console.error('[KIWIFY_WEBHOOK] Falha ao tirar da equipe quem comprou:', unlinkError.message)
        }

        const finalStatus = isCanceled ? 'canceled' : (isActive ? 'active' : 'inactive')
        
        // Se for cancelado, forçamos a expiração para o passado para garantir bloqueio
        let trialEndsAt = null
        if (isCanceled) {
            trialEndsAt = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString() // Ontem
        } else {
            // GRACE PERIOD (Carência centralizada)
            const nextPayment = subscription?.next_payment || subscription?.customer_access?.access_until
            if (nextPayment) {
                const date = new Date(nextPayment)
                date.setHours(date.getHours() + SUBSCRIPTION_CONSTANTS.GRACE_PERIOD_HOURS)
                trialEndsAt = date.toISOString()
            } else if (isActive) {
                const d = new Date()
                d.setDate(d.getDate() + 30 + SUBSCRIPTION_CONSTANTS.GRACE_PERIOD_DAYS)
                trialEndsAt = d.toISOString()
            }
        }

        if (existingUser) {
            console.log(`[KIWIFY_WEBHOOK] Updating existing user: ${email} → status: ${finalStatus}`)
            
            const { data: planData } = await supabase.from('plans').select('id').eq('slug', planSlug).single()

            const updatePayload: any = {
                stripe_subscription_status: finalStatus,
                plan_id: planData?.id || undefined,
            }
            if (trialEndsAt) updatePayload.trial_ends_at = trialEndsAt

            const { error: updateError } = await supabase.from('profiles').update(updatePayload).eq('id', existingUser.id)
            
            if (updateError) {
                console.error('[KIWIFY_WEBHOOK] Update failed:', updateError.message)
            } else if (isActive && existingUser.stripe_subscription_status !== 'active') {
                // Passou do teste (ou de vencida) para pagante: avisa o dono. Renovação não avisa.
                await alertPaidAccount(supabase, { userId: existingUser.id, name: existingUser.name, email, whatsapp: existingUser.whatsapp })
            }
        } else if (isActive) {
            console.log(`[KIWIFY_WEBHOOK] Creating NEW user: ${email} for plan: ${planSlug}`)
            
            const fullName = customer.full_name || customer.FullName || customer.name || 'Cliente'
            const tempPassword = Math.random().toString(36).slice(-12)

            const { data: newUser, error: createError } = await supabase.auth.admin.createUser({
                email: email,
                password: tempPassword,
                email_confirm: true,
                user_metadata: { full_name: fullName }
            })

            if (createError) {
                console.error('[KIWIFY_WEBHOOK] Error creating user:', createError.message)
                return NextResponse.json({ error: 'Auth creation failed' }, { status: 500 })
            }

            const { data: planData } = await supabase.from('plans').select('id').eq('slug', planSlug).single()

            await supabase.from('profiles').upsert({
                id: newUser.user.id,
                email: email,
                plan_id: planData?.id,
                stripe_subscription_status: 'active',
                name: fullName,
                trial_ends_at: trialEndsAt || undefined
            })

            console.log(`[KIWIFY_WEBHOOK] ✅ New user provisioned: ${email}`)

            // A conta nasceu com senha aleatória: avisa a pessoa como entrar e avisa o dono.
            const welcome = await welcomePaidBuyer(supabase, { email, name: fullName, phone: customer.mobile || customer.phone || '' })
            console.log(`[KIWIFY_WEBHOOK] Acesso da conta nova: e-mail ${welcome.emailSent ? 'ok' : 'falhou'}, WhatsApp ${welcome.whatsappSent ? 'ok' : 'não'}, dono ${welcome.ownerAlerted ? 'avisado' : 'NÃO avisado'}${welcome.otherAccountEmail ? ', já tinha conta com outro e-mail' : ''}.`)
        }

        return NextResponse.json({ received: true })
    } catch (err: any) {
        console.error('[KIWIFY_WEBHOOK] Fatal Error:', err)
        return NextResponse.json({ error: err.message }, { status: 500 })
    }
}
