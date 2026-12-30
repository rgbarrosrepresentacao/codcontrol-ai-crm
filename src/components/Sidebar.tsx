'use client'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { supabase } from '@/lib/supabase'
import {
    Bot, LayoutDashboard, Smartphone, Brain, Users, Settings, LogOut, Shield, X, Menu,
    CreditCard, LifeBuoy, MessageSquare, Filter, PlayCircle, BookOpen, Megaphone, Phone,
    Rocket, MessageCircleCode, Building2, Clock, Package, ShoppingBag,
    PanelLeftClose, PanelLeftOpen, Download, TrendingUp, Send, type LucideIcon, Coins, ShieldCheck, History, FileText, Share2, FlaskConical, CalendarDays, UserPlus, Instagram } from 'lucide-react'
import { cn } from '@/lib/utils'
import { canUseMetaAPI } from '@/lib/plan-features'
import { AnnouncementBanner } from '@/components/AnnouncementBanner'

interface NavItem { href: string; label: string; icon: LucideIcon; external?: boolean }
interface NavGroup { title?: string; items: NavItem[] }

const SUPPORT_URL = 'https://wa.me/5598984426359?text=Ol%C3%A1!%20Preciso%20de%20suporte%20com%20o%20CodControl%20AI%20CRM.'

function buildGroups(isAdmin: boolean, metaAllowed: boolean, directAllowed: boolean): NavGroup[] {
    const groups: NavGroup[] = [
        { items: [{ href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard }] },
        {
            title: 'Vendas',
            items: [
                { href: '/dashboard/pedidos', label: 'Pedidos', icon: ShoppingBag },
                { href: '/dashboard/agenda', label: 'Agenda', icon: CalendarDays },
                { href: '/dashboard/chat', label: 'Chat ao Vivo', icon: MessageSquare },
                { href: '/dashboard/crm', label: 'CRM', icon: Users },
            ],
        },
        {
            title: 'Inteligência Artificial',
            items: [
                { href: '/dashboard/ia', label: 'Atendente IA', icon: Brain },
                { href: '/dashboard/ia/testar', label: 'Testar minha IA', icon: FlaskConical },
                { href: '/dashboard/produtos', label: 'Produtos', icon: Package },
                { href: '/dashboard/ia/campanhas', label: 'Campanhas', icon: Megaphone },
                { href: '/dashboard/conhecimento', label: 'Conhecimento', icon: BookOpen },
                { href: '/dashboard/ia/historico', label: 'Histórico das regras', icon: History },
            ],
        },
        {
            title: 'Canais',
            items: [
                { href: '/dashboard/whatsapp', label: 'WhatsApp', icon: Smartphone },
                ...(directAllowed ? [{ href: '/dashboard/direct', label: 'Direct do Instagram', icon: Instagram }] : []),
                ...(metaAllowed ? [
                    { href: '/dashboard/admin/meta-api', label: 'API Oficial', icon: MessageCircleCode },
                    { href: '/dashboard/central-meta', label: 'Central Meta', icon: Building2 },
                ] : []),
            ],
        },
        {
            title: 'Marketing',
            items: [
                { href: '/dashboard/lucro', label: 'Lucro por anúncio', icon: TrendingUp },
                { href: '/dashboard/paginas', label: 'Páginas de venda', icon: FileText },
                { href: '/dashboard/redes-sociais', label: 'Redes sociais', icon: Share2 },
                // "Pixel & Conversões" saiu do menu: o aviso de vendas à Meta agora fica em Lucro por anúncio.
                { href: '/dashboard/funis', label: 'Funis de Venda', icon: Filter },
                { href: '/dashboard/follow-up', label: 'Follow-up', icon: Clock },
                { href: '/dashboard/disparo', label: 'Disparo para clientes', icon: Send },
            ],
        },
        {
            title: 'Conta',
            items: [
                { href: '/dashboard/creditos', label: 'Créditos de IA', icon: Coins },
                { href: '/dashboard/vigia', label: 'Vigia e avisos', icon: ShieldCheck },
                { href: '/dashboard/claude', label: 'Conectar Claude', icon: Bot },
                { href: '/dashboard/equipe', label: 'Equipe', icon: UserPlus },
                { href: '/dashboard/app', label: 'APK para o celular', icon: Download },
                { href: '/dashboard/configuracoes', label: 'Configurações', icon: Settings },
                { href: '/dashboard/planos', label: 'Planos', icon: CreditCard },
                { href: '/dashboard/tutoriais', label: 'Área de Membros', icon: PlayCircle },
                { href: SUPPORT_URL, label: 'Suporte', icon: LifeBuoy, external: true },
            ],
        },
    ]
    if (isAdmin) {
        groups.push({
            title: 'Administração',
            items: [
                { href: '/dashboard/admin', label: 'Painel Admin', icon: Shield },
                { href: '/dashboard/admin/creditos', label: 'Créditos dos clientes', icon: Coins },
                { href: '/dashboard/admin/paginas', label: 'Pedidos de página', icon: FileText },
                { href: '/dashboard/admin/ligacao-ia', label: 'Ligação Automática IA', icon: Phone },
                { href: '/dashboard/blast', label: 'Disparo Inteligente', icon: Rocket },
            ],
        })
    }
    return groups
}

/** Menu do atendente: só o que ele pode abrir. */
const MEMBER_GROUPS: NavGroup[] = [
    {
        items: [
            { href: '/dashboard/chat', label: 'Chat ao Vivo', icon: MessageSquare },
            { href: '/dashboard/agenda', label: 'Agenda', icon: CalendarDays },
        ],
    },
    { title: 'Conta', items: [{ href: '/dashboard/app', label: 'APK para o celular', icon: Download }] },
]

/** Item ativo = o endereço mais específico que bate (ex.: /ia/campanhas não acende /ia junto). */
function activeHref(pathname: string, groups: NavGroup[]): string | null {
    let best: string | null = null
    for (const g of groups) for (const i of g.items) {
        if (i.external) continue
        const match = i.href === '/dashboard' ? pathname === '/dashboard' : (pathname === i.href || pathname.startsWith(i.href + '/'))
        if (match && (!best || i.href.length > best.length)) best = i.href
    }
    return best
}

interface SidebarProps {
    isAdmin?: boolean
    userName?: string
    userEmail?: string
    planName?: string
    planSlug?: string | null
    trialEndsAt?: string | null
    subscriptionStatus?: string | null
    /** Atendente: nome do dono (muda o menu). */
    memberOf?: string | null
    /** IA no Direct liberada para todos (até a Meta aprovar, só o admin vê o menu). */
    directPublic?: boolean
}

function SidebarLogo({ compact }: { compact?: boolean }) {
    return (
        <Link href="/dashboard" className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-emerald-600 flex items-center justify-center shrink-0">
                <Bot className="w-[18px] h-[18px] text-white" />
            </div>
            {!compact && (
                <div className="leading-tight min-w-0">
                    <div className="font-semibold text-[15px] text-slate-900 tracking-tight">CodControl</div>
                    <div className="text-[11px] text-slate-500">AI CRM</div>
                </div>
            )}
        </Link>
    )
}

interface BodyProps {
    compact: boolean
    groups: NavGroup[]
    current: string | null
    onToggle: () => void
    onNavigate: () => void
    onLogout: () => void
    userName?: string
    userEmail?: string
    planName?: string
    isAdmin?: boolean
    memberOf?: string | null
}

function SidebarBody({ compact, groups, current, onToggle, onNavigate, onLogout, userName, userEmail, planName, isAdmin, memberOf }: BodyProps) {
    const initials = (userName || 'U').split(' ').map(p => p[0]).join('').slice(0, 2).toUpperCase()
    return (
        <div className="flex flex-col h-full bg-white">
            <div className={cn('h-16 px-4 flex items-center justify-between border-b border-slate-100', compact && 'justify-center px-2')}>
                <SidebarLogo compact={compact} />
                {!compact && (
                    <div className="hidden md:flex items-center gap-0.5">
                        {!memberOf && <AnnouncementBanner placement="sidebar" />}
                        <button
                            onClick={onToggle}
                            className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
                            title="Recolher menu"
                        >
                            <PanelLeftClose className="w-4 h-4" />
                        </button>
                    </div>
                )}
            </div>

            <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-4">
                {compact && (
                    <button
                        onClick={onToggle}
                        className="w-full flex justify-center py-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                        title="Expandir menu"
                    >
                        <PanelLeftOpen className="w-4 h-4" />
                    </button>
                )}
                {groups.map((g, gi) => (
                    <div key={g.title || gi}>
                        {g.title && !compact && (
                            <div className="px-2.5 mb-1 text-[11px] font-medium text-slate-400">{g.title}</div>
                        )}
                        {g.title && compact && <div className="mx-2 mb-2 border-t border-slate-100" />}
                        <div className="space-y-0.5">
                            {g.items.map(item => {
                                const active = item.href === current
                                const cls = cn(
                                    'group relative flex items-center gap-2.5 h-9 px-2.5 rounded-lg text-[13px] font-medium transition-colors',
                                    active ? 'bg-emerald-50 text-emerald-700' : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100',
                                    compact && 'justify-center px-0',
                                )
                                const inner = (
                                    <>
                                        {active && <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r bg-emerald-600" />}
                                        <item.icon className={cn('w-[18px] h-[18px] shrink-0', active ? 'text-emerald-600' : 'text-slate-400 group-hover:text-slate-600')} />
                                        {!compact && <span className="truncate">{item.label}</span>}
                                    </>
                                )
                                return item.external ? (
                                    <a key={item.href} href={item.href} target="_blank" rel="noopener noreferrer" title={compact ? item.label : undefined} className={cls}>{inner}</a>
                                ) : (
                                    <Link key={item.href} href={item.href} onClick={onNavigate} title={compact ? item.label : undefined} className={cls}>{inner}</Link>
                                )
                            })}
                        </div>
                    </div>
                ))}
            </nav>

            <div className={cn('border-t border-slate-100 p-3', compact && 'px-2')}>
                <div className={cn('flex items-center gap-2.5', compact && 'flex-col')}>
                    <div className="w-9 h-9 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center text-xs font-semibold shrink-0" title={compact ? userName : undefined}>
                        {initials}
                    </div>
                    {!compact && (
                        <div className="flex-1 min-w-0">
                            <div className="text-[13px] font-medium text-slate-900 truncate">{userName || 'Usuário'}</div>
                            <div className="text-[11px] text-slate-500 truncate">
                                {memberOf ? `Atendente de ${memberOf}` : isAdmin ? userEmail : `Plano ${planName || 'Completo'}`}
                            </div>
                        </div>
                    )}
                    <button
                        onClick={onLogout}
                        title="Sair"
                        className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors shrink-0"
                    >
                        <LogOut className="w-4 h-4" />
                    </button>
                </div>
            </div>
        </div>
    )
}

export function Sidebar({ isAdmin, userName, userEmail, planName, planSlug, memberOf, directPublic }: SidebarProps) {
    const pathname = usePathname()
    const router = useRouter()
    const [mobileOpen, setMobileOpen] = useState(false)
    const [collapsed, setCollapsed] = useState(false)

    const handleLogout = async () => {
        await supabase.auth.signOut()
        toast.success('Até logo!')
        router.push('/login')
        router.refresh()
    }

    const groups = memberOf ? MEMBER_GROUPS : buildGroups(!!isAdmin, canUseMetaAPI({ is_admin: isAdmin ?? false, plan_slug: planSlug }), !!isAdmin || !!directPublic)
    const bodyProps = {
        groups,
        current: activeHref(pathname, groups),
        onToggle: () => setCollapsed(c => !c),
        onNavigate: () => setMobileOpen(false),
        onLogout: handleLogout,
        userName, userEmail, planName, isAdmin, memberOf,
    }

    return (
        <>
            {/* Celular: barra de cima com logo e botão do menu */}
            <header className="md:hidden fixed top-0 inset-x-0 z-40 h-14 px-4 flex items-center justify-between bg-white/90 backdrop-blur border-b border-slate-200">
                <SidebarLogo />
                <div className="flex items-center gap-1">
                {!memberOf && <AnnouncementBanner placement="mobile" />}
                <button
                    onClick={() => setMobileOpen(true)}
                    className="w-9 h-9 flex items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100"
                    aria-label="Abrir menu"
                >
                    <Menu className="w-5 h-5" />
                </button>
                </div>
            </header>

            {mobileOpen && (
                <div className="md:hidden fixed inset-0 z-[120] flex">
                    <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
                    <div className="relative w-72 max-w-[85vw] h-full shadow-xl">
                        <button
                            onClick={() => setMobileOpen(false)}
                            className="absolute top-4 right-3 z-10 w-8 h-8 flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                            aria-label="Fechar menu"
                        >
                            <X className="w-5 h-5" />
                        </button>
                        <SidebarBody compact={false} {...bodyProps} />
                    </div>
                </div>
            )}

            <aside className={cn(
                'hidden md:flex flex-col h-screen sticky top-0 shrink-0 border-r border-slate-200 bg-white transition-[width] duration-200 z-30',
                collapsed ? 'w-[72px]' : 'w-60',
            )}>
                <SidebarBody compact={collapsed} {...bodyProps} />
            </aside>
        </>
    )
}
