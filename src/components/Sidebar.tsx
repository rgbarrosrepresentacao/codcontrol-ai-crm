'use client'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { supabase } from '@/lib/supabase'
import {
    Bot, LayoutDashboard, Smartphone, Brain, Users,
    Settings, LogOut, ChevronRight, Shield, X, Menu, CreditCard, MessageCircle, MessageSquare,
    Filter, Truck, PlayCircle, BookOpen, Megaphone, Phone, Rocket, MessageCircleCode, Building2,
    BarChart3, Clock, Package, ShoppingBag
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { canUseMetaAPI } from '@/lib/plan-features'

const navItems = [
    { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { href: '/dashboard/whatsapp', label: 'WhatsApp', icon: Smartphone },
    { href: '/dashboard/ia', label: 'Inteligência Artificial', icon: Brain },
    { href: '/dashboard/ia/campanhas', label: 'Múltiplos Produtos', icon: Megaphone },
    { href: '/dashboard/produtos', label: 'Produtos', icon: Package },
    { href: '/dashboard/pedidos', label: 'Pedidos', icon: ShoppingBag },
    { href: '/dashboard/crm', label: 'CRM', icon: Users },
    { href: '/dashboard/chat', label: 'Chat ao Vivo', icon: MessageSquare },
    { href: '/dashboard/funis', label: 'Funis de Venda', icon: Filter },
    { href: '/dashboard/follow-up', label: 'Follow-up', icon: Clock },
    { href: '/dashboard/pixel', label: 'Pixel & Conversões', icon: BarChart3 },
    { href: '/dashboard/logistica', label: 'Logística', icon: Truck },
    { href: '/dashboard/conhecimento', label: 'Conhecimento da IA', icon: BookOpen },
    { href: '/dashboard/planos', label: 'Planos', icon: CreditCard },
    { href: '/dashboard/tutoriais', label: 'Área de Membros', icon: PlayCircle },
    { href: '/dashboard/configuracoes', label: 'Configurações', icon: Settings },
]

const adminItems = [
    { href: '/dashboard/admin', label: 'Painel Admin', icon: Shield },
    { href: '/dashboard/admin/ligacao-ia', label: 'Ligação Automática IA', icon: Phone },
]

interface SidebarProps {
    isAdmin?: boolean
    userName?: string
    userEmail?: string
    planName?: string
    planSlug?: string | null
    trialEndsAt?: string | null
    subscriptionStatus?: string | null
}

export function Sidebar({ isAdmin, userName, userEmail, planName, planSlug, trialEndsAt, subscriptionStatus }: SidebarProps) {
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

    const SidebarContent = () => (
        <div className="flex flex-col h-full bg-[#101828] text-slate-200">
            {/* Logo Header */}
            <div className={cn("p-5 border-b border-slate-800 flex items-center justify-between transition-all", collapsed && "p-3 justify-center")}>
                <Link href="/dashboard" className="flex items-center gap-3 overflow-hidden">
                    <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-teal-400 to-teal-600 flex items-center justify-center shadow-md shadow-teal-500/20 flex-shrink-0">
                        <Bot className="w-5 h-5 text-slate-950 font-black" />
                    </div>
                    {!collapsed && (
                        <div>
                            <div className="font-extrabold text-base text-white leading-tight tracking-tight">CodControl</div>
                            <div className="text-xs text-teal-400 font-semibold tracking-wider uppercase text-[10px]">AI CRM</div>
                        </div>
                    )}
                </Link>
                <button
                    onClick={() => setCollapsed(!collapsed)}
                    className="hidden md:flex items-center justify-center w-6 h-6 rounded-md bg-slate-800 text-slate-400 hover:text-white hover:bg-slate-700 transition-colors"
                    title={collapsed ? "Expandir menu" : "Recolher menu"}
                >
                    <ChevronRight className={cn("w-4 h-4 transition-transform duration-200", !collapsed && "rotate-180")} />
                </button>
            </div>

            {/* User Profile Info Card */}
            {!collapsed ? (
                <div className="p-4 border-b border-slate-800/80">
                    <div className="p-3 bg-slate-900/90 rounded-xl border border-slate-800/90 shadow-sm flex items-center gap-3">
                        <div className="w-9 h-9 rounded-lg bg-teal-500/20 border border-teal-500/30 flex items-center justify-center text-teal-400 font-bold text-sm flex-shrink-0">
                            {userName?.slice(0, 2).toUpperCase() || 'U'}
                        </div>
                        <div className="flex-1 min-w-0">
                            <div className="text-xs font-bold text-slate-100 truncate">{userName || 'Usuário'}</div>
                            <div className="text-[11px] text-slate-400 truncate">{userEmail || ''}</div>
                        </div>
                    </div>
                    {planName && (
                        <div className="mt-2 px-2.5 py-1 bg-teal-500/10 border border-teal-500/20 rounded-lg flex items-center justify-between">
                            <span className="text-[11px] text-teal-300 font-medium">Plano Atual</span>
                            <span className="text-[11px] text-teal-400 font-extrabold uppercase">{planName}</span>
                        </div>
                    )}
                </div>
            ) : (
                <div className="p-3 border-b border-slate-800 flex justify-center">
                    <div className="w-9 h-9 rounded-lg bg-teal-500/20 border border-teal-500/30 flex items-center justify-center text-teal-400 font-bold text-sm" title={userName}>
                        {userName?.slice(0, 2).toUpperCase() || 'U'}
                    </div>
                </div>
            )}

            {/* Navigation Menu */}
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto custom-scrollbar">
                {!collapsed && (
                    <div className="text-[10px] text-slate-400 font-bold uppercase tracking-wider mb-2 px-2">Menu Principal</div>
                )}
                {navItems.map((item) => {
                    const active = pathname === item.href || (item.href !== '/dashboard' && pathname.startsWith(item.href))
                    return (
                        <Link
                            key={item.href}
                            href={item.href}
                            onClick={() => setMobileOpen(false)}
                            title={collapsed ? item.label : undefined}
                            className={cn(
                                'flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-semibold transition-all duration-150',
                                active 
                                    ? 'bg-teal-500 text-slate-950 font-bold shadow-md shadow-teal-500/20' 
                                    : 'text-slate-300 hover:text-white hover:bg-slate-800/60',
                                collapsed && 'justify-center px-0'
                            )}
                        >
                            <item.icon className={cn("w-4 h-4 flex-shrink-0", active ? "text-slate-950" : "text-slate-400")} />
                            {!collapsed && <span>{item.label}</span>}
                            {!collapsed && active && <ChevronRight className="w-3 h-3 ml-auto text-slate-950 opacity-70" />}
                        </Link>
                    )
                })}

                {/* Suporte WhatsApp */}
                <div className="mt-3 pt-3 border-t border-slate-800">
                    <a
                        href="https://wa.me/5598985086010?text=Ol%C3%A1!%20Preciso%20de%20suporte%20com%20o%20CodControl%20AI%20CRM."
                        target="_blank"
                        rel="noopener noreferrer"
                        title={collapsed ? "Suporte" : undefined}
                        className={cn(
                            "flex items-center gap-3 px-3 py-2.5 text-xs font-semibold text-emerald-400 hover:text-emerald-300 hover:bg-emerald-500/10 rounded-xl transition-all",
                            collapsed && "justify-center px-0"
                        )}
                    >
                        <MessageCircle className="w-4 h-4 flex-shrink-0 text-emerald-400" />
                        {!collapsed && <span>Suporte Técnico</span>}
                    </a>
                </div>

                {isAdmin && (
                    <>
                        <div className="mt-4 pt-3 border-t border-slate-800">
                            {!collapsed && (
                                <div className="text-[10px] text-slate-400 font-bold uppercase tracking-wider mb-2 px-2">Administração</div>
                            )}
                            {adminItems.map((item) => {
                                const active = pathname.startsWith(item.href)
                                return (
                                    <Link
                                        key={item.href}
                                        href={item.href}
                                        onClick={() => setMobileOpen(false)}
                                        title={collapsed ? item.label : undefined}
                                        className={cn(
                                            'flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-semibold transition-all duration-150 mb-1',
                                            active 
                                                ? 'bg-teal-500 text-slate-950 font-bold shadow-md shadow-teal-500/20' 
                                                : 'text-slate-300 hover:text-white hover:bg-slate-800/60',
                                            collapsed && 'justify-center px-0'
                                        )}
                                    >
                                        <item.icon className={cn("w-4 h-4 flex-shrink-0", active ? "text-slate-950" : "text-slate-400")} />
                                        {!collapsed && <span>{item.label}</span>}
                                    </Link>
                                )
                            })}

                            <Link
                                href="/dashboard/blast"
                                onClick={() => setMobileOpen(false)}
                                title={collapsed ? "Disparo Inteligente" : undefined}
                                className={cn(
                                    'flex items-center gap-3 px-3 py-2.5 text-xs font-bold transition-all mt-2 bg-gradient-to-r from-teal-500/10 to-emerald-500/10 border border-teal-500/20 rounded-xl hover:border-teal-500/40',
                                    pathname === '/dashboard/blast' ? 'text-teal-300 bg-teal-500/20 border-teal-500/40' : 'text-slate-300 hover:text-teal-300',
                                    collapsed && 'justify-center px-0'
                                )}
                            >
                                <Rocket className="w-4 h-4 text-teal-400 flex-shrink-0" />
                                {!collapsed && (
                                    <div className="flex flex-col min-w-0">
                                        <span className="truncate">Disparo Inteligente</span>
                                        <span className="text-[9px] text-teal-400/80 font-medium">Automação em Massa</span>
                                    </div>
                                )}
                            </Link>
                        </div>
                    </>
                )}

                {/* WhatsApp API Oficial + Central Meta */}
                {canUseMetaAPI({ is_admin: isAdmin ?? false, plan_slug: planSlug }) && (
                    <div className="mt-3 pt-3 border-t border-slate-800 space-y-1">
                        {!collapsed && (
                            <div className="text-[10px] text-slate-400 font-bold uppercase tracking-wider mb-2 px-2">Recursos PRO</div>
                        )}
                        <Link
                            href="/dashboard/central-meta"
                            onClick={() => setMobileOpen(false)}
                            title={collapsed ? "Central Meta" : undefined}
                            className={cn(
                                'flex items-center gap-3 px-3 py-2.5 text-xs font-bold transition-all bg-purple-500/10 border border-purple-500/20 rounded-xl hover:bg-purple-500/20',
                                pathname.startsWith('/dashboard/central-meta') ? 'text-purple-300 border-purple-500/50' : 'text-slate-300',
                                collapsed && 'justify-center px-0'
                            )}
                        >
                            <Building2 className="w-4 h-4 text-purple-400 flex-shrink-0" />
                            {!collapsed && <span>Central Meta</span>}
                        </Link>

                        <Link
                            href="/dashboard/admin/meta-api"
                            onClick={() => setMobileOpen(false)}
                            title={collapsed ? "WhatsApp API Oficial" : undefined}
                            className={cn(
                                'flex items-center gap-3 px-3 py-2.5 text-xs font-bold transition-all bg-emerald-500/10 border border-emerald-500/20 rounded-xl hover:bg-emerald-500/20',
                                pathname.startsWith('/dashboard/admin/meta-api') ? 'text-emerald-300 border-emerald-500/50' : 'text-slate-300',
                                collapsed && 'justify-center px-0'
                            )}
                        >
                            <MessageCircleCode className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                            {!collapsed && <span>WhatsApp API Oficial</span>}
                        </Link>
                    </div>
                )}
            </nav>

            {/* Logout Header */}
            <div className="p-3 border-t border-slate-800">
                <button
                    onClick={handleLogout}
                    title={collapsed ? "Sair" : undefined}
                    className={cn(
                        "w-full flex items-center gap-3 px-3 py-2.5 text-xs font-semibold text-slate-400 hover:text-red-400 hover:bg-red-500/10 rounded-xl transition-all",
                        collapsed && "justify-center px-0"
                    )}
                >
                    <LogOut className="w-4 h-4 flex-shrink-0" />
                    {!collapsed && <span>Sair do Sistema</span>}
                </button>
                {!collapsed && (
                    <div className="mt-3 px-2 flex items-center justify-between text-[10px] text-slate-400 font-mono">
                        <span>Status</span>
                        <span className="text-emerald-400 font-semibold flex items-center gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                            Online v1.6.0
                        </span>
                    </div>
                )}
            </div>
        </div>
    )

    return (
        <>
            {/* Mobile toggle */}
            <button
                onClick={() => setMobileOpen(true)}
                className="md:hidden fixed top-4 left-4 z-50 p-2.5 bg-white border border-slate-200 shadow-md rounded-xl text-slate-800"
            >
                <Menu className="w-5 h-5" />
            </button>

            {/* Mobile overlay */}
            {mobileOpen && (
                <div className="md:hidden fixed inset-0 z-50 flex">
                    <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
                    <div className="relative w-72 bg-[#101828] border-r border-slate-800 h-full">
                        <button onClick={() => setMobileOpen(false)} className="absolute top-4 right-4 text-slate-400 hover:text-white p-1">
                            <X className="w-5 h-5" />
                        </button>
                        <SidebarContent />
                    </div>
                </div>
            )}

            {/* Desktop sidebar */}
            <aside className={cn(
                "hidden md:flex flex-col bg-[#101828] border-r border-slate-800 h-screen sticky top-0 flex-shrink-0 transition-all duration-200 z-30 shadow-lg",
                collapsed ? "w-20" : "w-64"
            )}>
                <SidebarContent />
            </aside>
        </>
    )
}
