'use client'
import { usePathname, useRouter } from 'next/navigation'
import { AlertTriangle, ArrowRight, Clock, Zap, Building2, Sparkles } from 'lucide-react'
import { SUBSCRIPTION_CONSTANTS } from '@/lib/constants'

interface Plan {
    name: string
    price: string
    description: string
    link: string
    icon: any
    highlighted?: boolean
}

export function TrialWall({
    children,
    isAdmin,
    trialEndsAt,
    subscriptionStatus,
    isActiveAccount,
    affiliateId
}: {
    children: React.ReactNode,
    isAdmin: boolean,
    trialEndsAt: string | null,
    subscriptionStatus?: string | null,
    isActiveAccount?: boolean,
    affiliateId?: string | null
}) {
    const pathname = usePathname()
    const router = useRouter()
    const isPlanPage = pathname === '/dashboard/planos'

    // Admin tem passe livre
    if (isAdmin) return <>{children}</>

    // Conta bloqueada manualmente pelo Admin
    if (isActiveAccount === false) {
        return (
            <div className="absolute inset-x-0 top-0 bottom-0 z-50 flex items-center justify-center bg-background/95 backdrop-blur shadow-2xl overflow-hidden p-6">
                <div className="bg-secondary/40 border border-border p-8 rounded-2xl max-w-lg text-center gradient-card shadow-2xl relative">
                    <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-red-500 to-orange-500 rounded-t-2xl opacity-50"></div>
                    <div className="flex justify-center mb-6">
                        <div className="w-16 h-16 rounded-full bg-red-500/10 flex items-center justify-center border border-red-500/20">
                            <AlertTriangle className="w-8 h-8 text-red-400" />
                        </div>
                    </div>
                    <h2 className="text-2xl font-bold text-foreground mb-3">Acesso Interrompido</h2>
                    <p className="text-muted-foreground mb-6">
                        O seu acesso foi temporariamente bloqueado pela administração da plataforma. Entre em contato com o suporte se precisar de ajuda.
                    </p>
                </div>
            </div>
        )
    }

    // ─── LÓGICA DE ACESSO ─────────────────────────────────────────────────────
    const status = subscriptionStatus || ''

    // Usuários pagantes (Kiwify ou Stripe): active, paid, aprovado, approved
    const isPaidStatus = ['paid', 'active', 'aprovado', 'approved'].includes(status)

    if (isPaidStatus) {
        // Usuário legado SEM data de vencimento → acesso total sempre (compatibilidade)
        if (!trialEndsAt) return <>{children}</>

        // Usuário pagante COM data de vencimento → verifica prazo + carência centralizada
        const expiresAt = new Date(trialEndsAt)
        const graceEnd  = new Date(expiresAt.getTime() + SUBSCRIPTION_CONSTANTS.GRACE_PERIOD_MS)
        const now       = new Date()

        if (now <= graceEnd) {
            // Dentro do prazo ou dentro da carência → libera
            return <>{children}</>
        }
        // Fora do prazo E fora da carência → cai no TrialWall abaixo
    }

    // Usuários em período de trial (lógica sem mudança — já estava correta)
    if (status === 'trialing' && trialEndsAt) {
        const expiresAt = new Date(trialEndsAt)
        const graceEnd  = new Date(expiresAt.getTime() + SUBSCRIPTION_CONSTANTS.GRACE_PERIOD_MS)
        const now       = new Date()

        if (now <= graceEnd) {
            // Ainda dentro do trial (ou carência centralizada)
            return <>{children}</>
        }
        // Trial expirado e fora da carência — cai no TrialWall
    }

    // Página de planos sempre liberada (exceto ban)
    if (isPlanPage) return <>{children}</>

    // ─── MONTAR LINKS COM AFILIADO ────────────────────────────────────────────
    const appendAffiliate = (url: string) => {
        if (!affiliateId) return url
        const separator = url.includes('?') ? '&' : '?'
        return `${url}${separator}afid=${affiliateId}`
    }

    const plans: Plan[] = [
        {
            name: 'Básico',
            price: 'R$ 97/mês',
            description: '1 WhatsApp · IA completa · CRM · Suporte',
            link: appendAffiliate('https://pay.kiwify.com.br/3TM6aEC'),
            icon: Zap,
        },
        {
            name: 'Pro',
            price: 'R$ 297/mês',
            description: '3 WhatsApps · Tudo do Básico + Relatórios avançados',
            link: appendAffiliate('https://pay.kiwify.com.br/ZuTZPsY'),
            icon: Sparkles,
            highlighted: true,
        },
        {
            name: 'Agência',
            price: 'R$ 1.000/ano',
            description: '10 WhatsApps · Multi-tenant · White label · API',
            link: appendAffiliate('https://pay.kiwify.com.br/oq7PYnd'),
            icon: Building2,
        },
    ]

    // ─── TELA DE TRIAL EXPIRADO ───────────────────────────────────────────────
    return (
        <div className="absolute inset-x-0 top-0 bottom-0 z-50 flex items-center justify-center bg-background/95 backdrop-blur shadow-2xl overflow-hidden p-6 overflow-y-auto">
            <div className="w-full max-w-2xl text-center py-8">
                <div className="flex justify-center mb-6">
                    <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center border border-primary/20">
                        <Clock className="w-8 h-8 text-primary" />
                    </div>
                </div>

                <h2 className="text-3xl font-bold text-foreground mb-3">
                    Seu período de teste encerrou
                </h2>
                <p className="text-muted-foreground mb-8 max-w-md mx-auto">
                    Esperamos que tenha gostado do <strong>CodControl AI CRM</strong>! Escolha um plano abaixo para continuar vendendo com sua IA e não perder nenhum cliente.
                </p>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
                    {plans.map((plan) => {
                        const Icon = plan.icon
                        return (
                            <div
                                key={plan.name}
                                className={`relative gradient-card border rounded-2xl p-6 text-left transition-all hover:scale-105 ${plan.highlighted ? 'border-primary shadow-lg shadow-primary/20' : 'border-border'}`}
                            >
                                {plan.highlighted && (
                                    <div className="absolute -top-3 left-1/2 -translate-x-1/2 bg-primary text-black text-xs font-bold px-3 py-1 rounded-full">
                                        MAIS POPULAR
                                    </div>
                                )}
                                <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center mb-4">
                                    <Icon className="w-5 h-5 text-primary" />
                                </div>
                                <h3 className="text-lg font-bold text-foreground mb-1">{plan.name}</h3>
                                <p className="text-2xl font-bold text-primary mb-2">{plan.price}</p>
                                <p className="text-xs text-muted-foreground mb-4">{plan.description}</p>
                                <a
                                    href={plan.link}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className={`w-full flex items-center justify-center gap-2 py-2.5 rounded-lg font-semibold text-sm transition-all ${plan.highlighted ? 'gradient-primary text-white hover:opacity-90' : 'bg-secondary text-foreground hover:bg-secondary/80 border border-border'}`}
                                >
                                    Assinar agora <ArrowRight className="w-4 h-4" />
                                </a>
                            </div>
                        )
                    })}
                </div>

                <p className="text-xs text-muted-foreground">
                    Pague com o mesmo e-mail que você usa para entrar no CodControl. Assim que o pagamento for confirmado, seu acesso é liberado sozinho. ⚡
                </p>
            </div>
        </div>
    )
}
