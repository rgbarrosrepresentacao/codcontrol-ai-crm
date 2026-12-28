import { createSupabaseServerClient } from '@/lib/supabase-server'
import { redirect } from 'next/navigation'
import { Sidebar } from '@/components/Sidebar'
import { TrialWall } from '@/components/TrialWall'
import { SubscriptionAlert } from '@/components/SubscriptionAlert'
import { OpenAiKeyAlert } from '@/components/OpenAiKeyAlert'
import { AccountProvider, MemberGuard } from '@/components/team/AccountProvider'
import { MemberBlocked } from '@/components/team/MemberBlocked'
import { getSupabaseAdmin } from '@/lib/supabase-admin'
import { resolveAccount } from '@/services/team/account'
import { ownerHasAccess } from '@/services/team/team'

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
    const supabase = await createSupabaseServerClient()
    const { data: { user } } = await supabase.auth.getUser()

    if (!user) redirect('/login')

    // Atendente da equipe: trabalha na conta do dono e só vê o chat, a agenda e o app
    const account = await resolveAccount(user.id)
    if (account.member) {
        const { data: owner } = await getSupabaseAdmin()
            .from('profiles')
            .select('name, is_admin, is_active, stripe_subscription_status, trial_ends_at')
            .eq('id', account.accountId)
            .single()
        const ownerName = owner?.name || 'a loja'
        return (
            <AccountProvider value={{ userId: user.id, accountId: account.accountId, isMember: true, myName: account.member.name }}>
                <div className="flex h-screen overflow-hidden bg-[#F5F7FB] text-[#101828]">
                    <Sidebar memberOf={ownerName} userName={account.member.name} userEmail={user.email} />
                    <main className="flex-1 overflow-y-auto relative bg-[#F5F7FB] pt-14 md:pt-0">
                        {ownerHasAccess(owner) ? <MemberGuard>{children}</MemberGuard> : <MemberBlocked ownerName={ownerName} />}
                    </main>
                </div>
            </AccountProvider>
        )
    }

    const { data: profile } = await supabase
        .from('profiles')
        .select('*, plans(name, slug)')
        .eq('id', user.id)
        .single()

    const planName     = (profile as any)?.plans?.name || 'Básico'
    const planSlug     = (profile as any)?.plans?.slug || 'basico'
    const affiliateId  = (profile as any)?.affiliate_id || null

    return (
        <AccountProvider value={{ userId: user.id, accountId: user.id, isMember: false, myName: profile?.name || user.email?.split('@')[0] || 'Você' }}>
            <div className="flex h-screen overflow-hidden bg-[#F5F7FB] text-[#101828]">
                <Sidebar
                    isAdmin={profile?.is_admin}
                    directPublic={process.env.INSTAGRAM_DIRECT_PUBLIC === 'true'}
                    userName={profile?.name || user.email?.split('@')[0]}
                    userEmail={user.email}
                    planName={planName}
                    planSlug={planSlug}
                    trialEndsAt={profile?.trial_ends_at}
                    subscriptionStatus={profile?.stripe_subscription_status}
                />
                <main className="flex-1 overflow-y-auto relative bg-[#F5F7FB] pt-14 md:pt-0">
                    {/* Alerta de vencimento de mensalidade — aparece quando faltam ≤7 dias */}
                    <SubscriptionAlert
                        trialEndsAt={profile?.trial_ends_at ?? null}
                        subscriptionStatus={profile?.stripe_subscription_status ?? null}
                        planName={planName}
                        isAdmin={profile?.is_admin}
                        affiliateId={affiliateId}
                        buyerEmail={user.email}
                        buyerName={profile?.name}
                    />
                    {/* Alerta de status da chave OpenAI */}
                    <OpenAiKeyAlert
                        openaiKeyStatus={profile?.openai_key_status ?? null}
                        isAdmin={profile?.is_admin}
                    />
                    <TrialWall
                        isAdmin={profile?.is_admin}
                        trialEndsAt={profile?.trial_ends_at}
                        subscriptionStatus={profile?.stripe_subscription_status}
                        isActiveAccount={profile?.is_active}
                        affiliateId={affiliateId}
                        buyerEmail={user.email}
                        buyerName={profile?.name}
                    >
                        {children}
                    </TrialWall>
                </main>
            </div>
        </AccountProvider>
    )
}

