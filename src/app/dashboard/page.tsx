import { createSupabaseServerClient } from '@/lib/supabase-server'
import { redirect } from 'next/navigation'
import { resolveAccount } from '@/services/team/account'
import {
    MessageSquare, Users, Clock, MessageCircle, UserPlus, ShoppingBag,
    DollarSign, Percent, Truck, Send, AlertCircle, CheckCircle2,
} from 'lucide-react'
import { formatDate } from '@/lib/utils'
import { MetricCard } from './components/MetricCard'
import { WhatsAppStatus } from './components/WhatsAppStatus'
import { VigiaBadge } from './components/VigiaBadge'
import { BusinessTypeCard } from './components/BusinessTypeCard'
import { MessageVolumeChart, SalesChart } from './components/DashboardCharts'
import {
    averageResponseSeconds, formatDuration, percentChange, salesSummary,
    isInstanceOnline, conversionRate, startOfTodaySP, type DashMessage, type DashOrder,
} from '@/lib/dashboard-metrics'

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

export default async function DashboardPage() {
    const supabase = await createSupabaseServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) redirect('/login')
    // Atendente não tem painel de números: vai direto para o chat
    if ((await resolveAccount(user.id)).member) redirect('/dashboard/chat')

    const now = new Date()
    const todayStart = startOfTodaySP(now)
    const yesterdayStart = new Date(todayStart.getTime() - 86400000)
    const weekStart = new Date(todayStart.getTime() - 6 * 86400000)

    // Tudo em paralelo; cada consulta só enxerga os dados deste usuário (RLS).
    const [dashRes, ordersRes, toLaunchRes, msgsRes, instRes, bizRes] = await Promise.all([
        supabase.rpc('get_dashboard_stats', { p_user_id: user.id }),
        supabase.from('orders').select('created_at, status, total_price')
            .eq('user_id', user.id).gte('created_at', weekStart.toISOString()),
        supabase.from('orders').select('id', { count: 'exact', head: true })
            .eq('user_id', user.id).eq('status', 'lancar'),
        supabase.from('messages').select('conversation_id, instance_id, from_me, created_at')
            .eq('user_id', user.id).gte('created_at', yesterdayStart.toISOString())
            .order('created_at', { ascending: true }).limit(20000),
        supabase.from('whatsapp_instances')
            .select('id, display_name, instance_name, phone_number, status, provider_type, meta_status')
            .eq('user_id', user.id).neq('provider_type', 'INSTAGRAM').order('created_at', { ascending: false }),
        supabase.from('profiles').select('business_type').eq('id', user.id).maybeSingle(),
    ])
    if (dashRes.error) console.error('[DASHBOARD] RPC Error:', dashRes.error)

    const dash = dashRes.data
    const profile = dash?.profile || {}
    const stats = dash?.stats || {}
    const isAdmin = profile?.is_admin === true
    // "Como você vende?": vazio = ainda não respondeu (erro ao ler = não mostra a pergunta).
    const businessType: string | null = bizRes.error ? 'entrega' : (bizRes.data?.business_type ?? null)
    const usesDelivery = businessType === null || businessType === 'entrega'
    const ownWay = businessType === 'livre'

    // ─── Vendas ───────────────────────────────────────────────────────────────
    const sales = salesSummary((ordersRes.data || []) as DashOrder[], now)
    const toLaunch = toLaunchRes.count ?? sales.toLaunch
    const tConvs = stats.today_conversations || 0
    const yConvs = stats.yesterday_conversations || 0
    const conversion = conversionRate(sales.todayCount, tConvs)
    const yConversion = conversionRate(sales.yesterdayCount, yConvs)

    // ─── Atendimento ──────────────────────────────────────────────────────────
    const msgs = (msgsRes.data || []) as DashMessage[]
    const todayMsgs = msgs.filter(m => Date.parse(m.created_at) >= todayStart.getTime())
    const yMsgs = msgs.filter(m => Date.parse(m.created_at) < todayStart.getTime())
    const respToday = averageResponseSeconds(todayMsgs)
    const respYesterday = averageResponseSeconds(yMsgs)
    const respTrend = respToday.avg !== null && respYesterday.avg !== null
        ? percentChange(respToday.avg, respYesterday.avg) : null

    const tMsgRec = stats.today_messages_rec || 0
    const tMsgSent = stats.today_messages_sent || 0
    const tContacts = stats.today_contacts || 0
    const openConversations = stats.open_conversations || 0

    const messageVolumeData = dash?.hourly_messages || []
    const peak = messageVolumeData.reduce(
        (p: { hour: string; count: number }, c: { hour: string; count: number }) => (c.count > p.count ? c : p),
        { hour: '', count: 0 },
    )

    // ─── Números de WhatsApp (status real + mensagens de hoje) ────────────────
    const instances = (instRes.data || []).map(inst => ({
        id: inst.id,
        display_name: inst.display_name,
        instance_name: inst.instance_name,
        phone_number: inst.phone_number,
        status: inst.status,
        online: isInstanceOnline(inst),
        is_meta: inst.provider_type === 'META',
        received_today: todayMsgs.filter(m => m.instance_id === inst.id && !m.from_me).length,
        sent_today: todayMsgs.filter(m => m.instance_id === inst.id && m.from_me).length,
    }))
    const offline = instances.filter(i => !i.online).length

    // ─── Plano ────────────────────────────────────────────────────────────────
    const planName = profile.plan_name || 'Básico'
    const trialEndsAt = profile.trial_ends_at
    const subscriptionStatus = profile.stripe_subscription_status

    return (
        <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-[1400px] mx-auto">

            {/* ── Cabeçalho ─────────────────────────────────────────────── */}
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-semibold text-slate-900 tracking-tight">
                        Olá, {profile?.name?.split(' ')[0] || 'usuário'} 👋
                    </h1>
                    <p className="text-slate-500 text-sm mt-1">
                        {formatDate(now)} — seus números de hoje
                    </p>
                </div>

                <div className="flex items-center gap-3 flex-wrap">
                    <VigiaBadge />
                    {instances.length > 0 && (
                        <a href="/dashboard/whatsapp" className={
                            offline === 0
                                ? 'px-3 py-2 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700 text-xs font-semibold flex items-center gap-1.5'
                                : 'px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold flex items-center gap-1.5'
                        }>
                            {offline === 0
                                ? <><CheckCircle2 className="w-3.5 h-3.5" /> Todos os números funcionando</>
                                : <><AlertCircle className="w-3.5 h-3.5" /> {offline} {offline === 1 ? 'número fora do ar' : 'números fora do ar'}</>}
                        </a>
                    )}
                    {!isAdmin && (
                        <div className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-700">
                            {subscriptionStatus !== 'active' && trialEndsAt
                                ? <>Modo teste até {new Date(trialEndsAt).toLocaleDateString('pt-BR')}</>
                                : <>Plano {planName}</>}
                        </div>
                    )}
                </div>
            </div>

            {businessType === null && <BusinessTypeCard userId={user.id} />}

            {/* ── Vendas de hoje ────────────────────────────────────────── */}
            <section className="space-y-3">
                <h2 className="text-[13px] font-medium text-slate-500">Vendas de hoje</h2>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    <MetricCard label="Pedidos" value={sales.todayCount} icon={ShoppingBag}
                        tone="emerald"
                        trend={percentChange(sales.todayCount, sales.yesterdayCount)}
                        description={`Ontem: ${sales.yesterdayCount}`} href="/dashboard/pedidos" />
                    <MetricCard label="Vendido" value={brl(sales.todayValue)} icon={DollarSign}
                        tone="teal"
                        trend={percentChange(sales.todayValue, sales.yesterdayValue)}
                        description={`Ontem: ${brl(sales.yesterdayValue)}`} />
                    <MetricCard label="Conversas que viraram pedido"
                        value={conversion === null ? '—' : `${conversion}%`} icon={Percent}
                        tone="violet"
                        description={`${sales.todayCount} de ${tConvs} conversas · ontem ${yConversion === null ? '—' : `${yConversion}%`}`} />
                    {usesDelivery || ownWay
                        ? <MetricCard label={ownWay ? 'A enviar' : 'A lançar na Logzz'} value={toLaunch} icon={Truck}
                            tone={toLaunch > 0 ? 'amber' : 'slate'}
                            description={toLaunch > 0 ? (ownWay ? 'Clique para ver' : 'Clique para lançar') : (ownWay ? 'Tudo enviado' : 'Tudo lançado')} href="/dashboard/pedidos" />
                        : <MetricCard label="Conversas em aberto" value={openConversations} icon={MessageCircle}
                            tone={openConversations > 0 ? 'amber' : 'slate'}
                            description="Clique para ver as conversas" href="/dashboard/chat" />}
                </div>
            </section>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="lg:col-span-2">
                    <SalesChart data={sales.last7} />
                </div>

                {/* ── Atendimento de hoje ─────────────────────────────────── */}
                <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
                    <h3 className="font-semibold text-[15px] text-slate-900">Atendimento de hoje</h3>
                    <p className="text-xs text-slate-500 mb-4">Como a IA e a equipe estão respondendo</p>
                    <ul className="divide-y divide-slate-100 text-sm">
                        {[
                            { icon: MessageCircle, label: 'Conversas iniciadas', value: String(tConvs), sub: `ontem ${yConvs}` },
                            { icon: Users, label: 'Conversas em aberto', value: String(openConversations) },
                            { icon: UserPlus, label: 'Novos contatos', value: String(tContacts), sub: `ontem ${stats.yesterday_contacts || 0}` },
                            { icon: MessageSquare, label: 'Mensagens recebidas', value: String(tMsgRec) },
                            { icon: Send, label: 'Mensagens enviadas', value: String(tMsgSent) },
                            {
                                icon: Clock, label: 'Tempo médio de resposta', value: formatDuration(respToday.avg),
                                sub: respYesterday.avg === null ? undefined
                                    : `ontem ${formatDuration(respYesterday.avg)}${respTrend === null ? '' : respTrend <= 0 ? ' · mais rápido hoje' : ' · mais lento hoje'}`,
                            },
                            { icon: Clock, label: 'Horário com mais mensagens', value: peak.count > 0 ? peak.hour : '—' },
                        ].map(row => (
                            <li key={row.label} className="flex items-center gap-3 py-2.5">
                                <row.icon className="w-4 h-4 text-slate-400 shrink-0" />
                                <div className="flex-1 min-w-0">
                                    <div className="text-slate-700">{row.label}</div>
                                    {row.sub && <div className="text-[11px] text-slate-400">{row.sub}</div>}
                                </div>
                                <div className="font-medium text-slate-900 tabular-nums">{row.value}</div>
                            </li>
                        ))}
                    </ul>
                </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <MessageVolumeChart data={messageVolumeData} />
                <div className="lg:col-span-2">
                    <WhatsAppStatus instances={instances} />
                </div>
            </div>
        </div>
    )
}
