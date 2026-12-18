import { createSupabaseServerClient } from '@/lib/supabase-server'
import { redirect } from 'next/navigation'
import { CreditCard, CheckCircle2, Code2, Star, Info, MessageCircle } from 'lucide-react'
import { CheckoutButton } from '@/components/CheckoutButton'
import { GoogleAdsConversion } from '@/components/GoogleAdsConversion'
import { COMPLETE_PLAN, SOURCE_CODE_OFFER } from '@/lib/offers'

export default async function PlanosPage() {
    const supabase = await createSupabaseServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) redirect('/login')

    const { data: profileData } = await supabase.from('profiles').select('*').eq('id', user.id).single()
    const profile = profileData as any
    const status = String(profile?.stripe_subscription_status || '').toLowerCase()
    const isPaid = ['paid', 'active', 'aprovado', 'approved'].includes(status)
    const isTrial = status === 'trialing'
    const trialEnds = profile?.trial_ends_at ? new Date(profile.trial_ends_at).toLocaleDateString('pt-BR') : null

    return (
        <div className="p-6 md:p-8 space-y-8 animate-fade-in">
            <GoogleAdsConversion />
            <div className="text-center">
                <h1 className="text-3xl font-bold text-foreground flex items-center justify-center gap-2 mb-2">
                    <CreditCard className="w-7 h-7 text-primary" />Planos e Assinatura
                </h1>
                <p className="text-muted-foreground">Um plano só, com tudo liberado.</p>
                {user.email && (
                    <p className="text-sm text-amber-500 mt-2">
                        Na hora de pagar, use o mesmo e-mail da sua conta: <strong>{user.email}</strong>. Assim o acesso é liberado sozinho.
                    </p>
                )}
            </div>

            {/* Situação atual */}
            <div className="gradient-card border border-primary/30 rounded-xl p-4 flex items-center justify-between max-w-4xl mx-auto">
                <div>
                    <div className="text-sm font-semibold text-foreground">
                        Sua conta: <span className="text-primary">{isPaid ? `${COMPLETE_PLAN.name} (ativo)` : isTrial ? 'Teste grátis' : 'Sem assinatura'}</span>
                    </div>
                    <div className="text-xs text-muted-foreground">
                        {isPaid ? 'A cobrança renova sozinha todo mês pela Kiwify.' : isTrial && trialEnds ? `Seu teste vai até ${trialEnds}. Assine para não parar.` : 'Assine para continuar usando.'}
                    </div>
                </div>
                <CheckCircle2 className="w-5 h-5 text-primary" />
            </div>

            <div className="grid md:grid-cols-2 gap-6 max-w-4xl mx-auto items-stretch">
                {/* Plano único */}
                <div className="relative rounded-2xl border border-primary glow-primary gradient-card p-8 flex flex-col">
                    <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                        <span className="gradient-primary text-white text-xs font-bold px-4 py-1 rounded-full flex items-center gap-1">
                            <Star className="w-3 h-3 fill-current" />TUDO LIBERADO
                        </span>
                    </div>
                    <h3 className="text-foreground font-bold text-xl mb-1">{COMPLETE_PLAN.name}</h3>
                    <div className="flex items-baseline gap-1 mb-1">
                        <span className="text-4xl font-bold text-foreground">{COMPLETE_PLAN.price}</span>
                        <span className="text-muted-foreground text-sm">{COMPLETE_PLAN.period}</span>
                    </div>
                    <p className="text-xs text-muted-foreground mb-6">Teste grátis de {COMPLETE_PLAN.trialDays} dias. Cancele quando quiser.</p>

                    <ul className="space-y-2.5 mb-8 flex-1">
                        {COMPLETE_PLAN.features.map(f => (
                            <li key={f} className="flex items-center gap-2 text-sm text-muted-foreground">
                                <CheckCircle2 className="w-4 h-4 text-primary flex-shrink-0" />{f}
                            </li>
                        ))}
                    </ul>

                    {isPaid ? (
                        <div className="w-full text-center py-3 rounded-xl border border-emerald-500/30 text-emerald-400 text-sm font-semibold flex items-center justify-center gap-2">
                            <CheckCircle2 className="w-4 h-4" /> Plano ativo
                        </div>
                    ) : (
                        <CheckoutButton
                            priceId={null}
                            kiwifyUrl={COMPLETE_PLAN.checkoutUrl || null}
                            isPopular
                            affiliateId={profile?.affiliate_id}
                            buyerEmail={user.email}
                            buyerName={profile?.name}
                            label="Assinar agora"
                        />
                    )}
                </div>

                {/* Venda do código */}
                <div className="relative rounded-2xl border border-border gradient-card p-8 flex flex-col">
                    <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center mb-3">
                        <Code2 className="w-5 h-5 text-primary" />
                    </div>
                    <h3 className="text-foreground font-bold text-xl mb-1">{SOURCE_CODE_OFFER.name}</h3>
                    <div className="flex items-baseline gap-2 mb-1">
                        <span className="text-4xl font-bold text-foreground">{SOURCE_CODE_OFFER.price}</span>
                        <span className="text-muted-foreground text-sm">{SOURCE_CODE_OFFER.period}</span>
                    </div>
                    <p className="text-xs text-muted-foreground mb-6">Para quem quer ter o próprio CodControl, no seu servidor e com a sua marca.</p>

                    <ul className="space-y-2.5 mb-4">
                        {SOURCE_CODE_OFFER.includes.map(f => (
                            <li key={f} className="flex items-center gap-2 text-sm text-muted-foreground">
                                <CheckCircle2 className="w-4 h-4 text-primary flex-shrink-0" />{f}
                            </li>
                        ))}
                    </ul>
                    <div className="space-y-2 mb-8 flex-1">
                        <p className="text-xs text-muted-foreground flex gap-2"><Info className="w-4 h-4 flex-shrink-0 text-amber-500" /><span><strong>Licença:</strong> {SOURCE_CODE_OFFER.license}</span></p>
                        <p className="text-xs text-muted-foreground flex gap-2"><Info className="w-4 h-4 flex-shrink-0 text-amber-500" /><span>{SOURCE_CODE_OFFER.notIncluded}</span></p>
                    </div>

                    <a
                        href={SOURCE_CODE_OFFER.contactUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full font-semibold py-3 rounded-xl border border-border hover:bg-secondary text-foreground text-sm flex items-center justify-center gap-2 transition-all"
                    >
                        <MessageCircle className="w-4 h-4" /> Falar no WhatsApp para comprar
                    </a>
                </div>
            </div>

            {/* Formas de pagamento */}
            <div className="gradient-card border border-border rounded-xl p-6 text-center max-w-4xl mx-auto">
                <h3 className="font-semibold text-foreground mb-1">💳 Formas de pagamento</h3>
                <p className="text-muted-foreground text-sm mb-4">O pagamento é feito pela Kiwify, com segurança.</p>
                <div className="flex gap-4 justify-center">
                    <div className="flex items-center gap-2 px-5 py-3 border border-border rounded-xl text-sm text-foreground font-medium">📱 <span>PIX</span></div>
                    <div className="flex items-center gap-2 px-5 py-3 border border-border rounded-xl text-sm text-foreground font-medium">💳 <span>Cartão de crédito</span></div>
                </div>
            </div>
        </div>
    )
}
