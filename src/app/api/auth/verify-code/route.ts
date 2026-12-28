import { NextRequest, NextResponse } from 'next/server'
import { PLAN_SLUG } from '@/lib/offers'
import { setupNewAccountWallet } from '@/services/ai-credits/wallet'
import { getSupabaseAdmin } from '@/lib/supabase-admin'
import { sendSignupWelcome, signupWhatsApp } from '@/services/signup/signup-code'
import { alertNewSignup } from '@/services/signup/signup-alert'
import { cleanAffiliateId } from '@/lib/affiliate'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
    const supabase = getSupabaseAdmin()

    try {
        const body = await req.json()
        const { whatsapp, code, email, name, password, affiliate_id } = body

        if (!whatsapp || !code || !email || !password) {
            return NextResponse.json({ error: 'Dados incompletos.' }, { status: 400 })
        }

        // Igual ao envio do código (com o 9), para achar o código e dar o teste uma vez só por WhatsApp
        const formattedWA = signupWhatsApp(whatsapp)
        const emailNorm = email.toLowerCase().trim()

        console.log(`[OTP_VERIFY_START] whatsapp=${formattedWA} | code=${code.slice(0, 2)}****`)

        // ─── VALIDAR CÓDIGO ───────────────────────────────────────────────────
        const { data: activation, error: fetchError } = await supabase
            .from('activation_codes')
            .select('*')
            .eq('whatsapp', formattedWA)
            .eq('code', code)
            .eq('used', false)
            .gte('expires_at', new Date().toISOString())
            .order('created_at', { ascending: false })
            .limit(1)
            .single()

        if (fetchError || !activation) {
            console.warn(`[OTP_VERIFY_FAILED] whatsapp=${formattedWA} | reason=invalid_or_expired`)
            return NextResponse.json(
                { error: 'Código inválido ou expirado. Solicite um novo código.' },
                { status: 400 }
            )
        }

        // ─── MARCAR CÓDIGO COMO USADO ─────────────────────────────────────────
        await supabase
            .from('activation_codes')
            .update({ used: true })
            .eq('id', activation.id)

        // ─── CRIAR USUÁRIO NO SUPABASE AUTH ───────────────────────────────────
        const { data: newUser, error: authError } = await supabase.auth.admin.createUser({
            email: emailNorm,
            password,
            email_confirm: true,
            user_metadata: { full_name: name || 'Usuário' }
        })

        if (authError) {
            // E-mail que já tem conta: manda para o login.
            // (O Supabase responde "A user with this email address has already been registered".)
            if (authError.code === 'email_exists' || /already (been )?registered/i.test(authError.message)) {
                return NextResponse.json(
                    { error: 'Este e-mail já está cadastrado. Acesse pelo login.' },
                    { status: 409 }
                )
            }
            console.error('[VERIFY_CODE] Erro ao criar usuário:', authError.message)
            return NextResponse.json({ error: 'Erro ao criar conta.' }, { status: 500 })
        }

        const userId = newUser.user.id

        // ─── CALCULAR TRIAL ───────────────────────────────────────────────────
        const trialEndsAt = new Date()
        trialEndsAt.setDate(trialEndsAt.getDate() + 7)

        // ─── PLANO ÚNICO (COMPLETO) ───────────────────────────────────────────
        const { data: planData } = await supabase
            .from('plans')
            .select('id')
            .eq('slug', PLAN_SLUG)
            .single()

        // ─── CRIAR PERFIL COM TRIAL ───────────────────────────────────────────
        const { error: profileError } = await supabase.from('profiles').upsert({
            id: userId,
            email: emailNorm,
            name: name || 'Usuário',
            whatsapp: formattedWA,
            affiliate_id: cleanAffiliateId(affiliate_id),
            stripe_subscription_status: 'trialing',
            plan_id: planData?.id || null,
            trial_ends_at: trialEndsAt.toISOString(),
            is_active: true,
        })

        if (profileError) {
            console.error('[VERIFY_CODE] Erro ao criar perfil:', profileError.message)
            return NextResponse.json({ error: 'Erro ao configurar perfil.' }, { status: 500 })
        }

        // ─── CRÉDITOS DE IA: carteira da conta nova e presente do teste ────────
        await setupNewAccountWallet(supabase, userId, formattedWA)

        // ─── MENSAGEM DE BOAS-VINDAS (pelo número de suporte; se falhar, a conta já está criada) ──
        await sendSignupWelcome(supabase, formattedWA)

        // ─── AVISO PARA O DONO DO CODCONTROL (não espera: a pessoa não fica parada por isso) ──
        void alertNewSignup(supabase, { userId, name, email: emailNorm, whatsapp: formattedWA })

        console.log(`[OTP_VERIFY_SUCCESS] email=${emailNorm} | whatsapp=${formattedWA} | userId=${userId} | trialEnds=${trialEndsAt.toISOString()}`)
        return NextResponse.json({ success: true, message: 'Conta criada e trial ativado com sucesso!' })

    } catch (err) {
        console.error('[VERIFY_CODE] Erro fatal:', err)
        return NextResponse.json({ error: 'Erro interno do servidor.' }, { status: 500 })
    }
}
