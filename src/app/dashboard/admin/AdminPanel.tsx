'use client'
import { useState } from 'react'
import { supabase } from '@/lib/supabase'
import { toast } from 'sonner'
import { 
    Shield, Users, Smartphone, Search, Ban, CheckCircle2, 
    Loader2, Megaphone, Trash2, Send, Clock, GraduationCap, 
    Plus, ExternalLink, FileText, Wallet,
    AlertCircle
} from 'lucide-react'
import { formatDate } from '@/lib/utils'
import { 
    toggleUserStatusAction, saveAnnouncementAction, 
    deleteAnnouncementAction, saveMaterialAction, deleteMaterialAction, 
    deleteUserAction
} from './actions'
import FinancePanel from './FinancePanel'


interface AdminPanelProps {
    users: any[]
    instances: any[]
    plans: any[]
    initialAnnouncements: any[]
    initialMaterials: any[]
}

export default function AdminPanel({ users, instances, plans, initialAnnouncements, initialMaterials }: AdminPanelProps) {
    const [activeTab, setActiveTab] = useState<'users' | 'finance' | 'academy' | 'communications'>('users')

    const [search, setSearch] = useState('')
    const [userFilter, setUserFilter] = useState<'all' | 'paid' | 'no_payment'>('all')
    const [toggling, setToggling] = useState<string | null>(null)
    const [deletingUser, setDeletingUser] = useState<string | null>(null)
    const [localUsers, setLocalUsers] = useState(users)
    
    // Announcements State
    const [announcement, setAnnouncement] = useState({ title: '', content: '', type: 'info' })
    const [sending, setSending] = useState(false)
    const [localAnnouncements, setLocalAnnouncements] = useState(initialAnnouncements)
    const [deletingAnnouncement, setDeletingAnnouncement] = useState<string | null>(null)

    // Academy Materials State
    const [material, setMaterial] = useState({ title: '', type: 'PDF', link: '' })
    const [savingMaterial, setSavingMaterial] = useState(false)

    const [localMaterials, setLocalMaterials] = useState(initialMaterials)
    const [deletingMaterial, setDeletingMaterial] = useState<string | null>(null)

    // Classificação rigorosa: apenas quem REALMENTE pagou via Kiwify
    const isPaid = (u: any) => {
        if (u.is_admin) return true
        
        // Verificamos o status da Kiwify E o status da assinatura (Stripe ou fallback da Kiwify)
        return u.stripe_subscription_status === 'paid' || 
               u.stripe_subscription_status === 'active' || 
               u.stripe_subscription_status === 'aprovado' || 
               u.stripe_subscription_status === 'approved'
    }

    // NOVA LÓGICA: Verifica se o pagante está com o acesso cortado pelo vencimento + 48h
    const isBlockedByExpiration = (u: any) => {
        if (u.is_admin || !isPaid(u) || !u.trial_ends_at) return false
        const graceEnd = new Date(new Date(u.trial_ends_at).getTime() + 48 * 60 * 60 * 1000)
        return new Date() > graceEnd
    }

    // Não Pagantes: Não pagaram E não são admins
    const isNoPayment = (u: any) => !isPaid(u) && !u.is_admin

    const paidCount = localUsers.filter(isPaid).length
    const noPaymentCount = localUsers.filter(isNoPayment).length
    const blockedByExpCount = localUsers.filter(isBlockedByExpiration).length

    const filtered = localUsers
        .filter(u => {
            if (userFilter === 'paid') return isPaid(u)
            if (userFilter === 'no_payment') return isNoPayment(u)
            return true
        })
        .filter(u =>
            u.name?.toLowerCase().includes(search.toLowerCase()) ||
            u.email?.toLowerCase().includes(search.toLowerCase())
        )

    const toggleUser = async (userId: string, isActive: boolean) => {
        setToggling(userId)
        try {
            await toggleUserStatusAction(userId, isActive)
            setLocalUsers(prev => prev.map(u => u.id === userId ? { ...u, is_active: !isActive } : u))
            toast.success(isActive ? 'Usuário bloqueado' : 'Usuário ativado')
        } catch {
            toast.error('Erro ao alterar usuário')
        }
        setToggling(null)
    }


    const deleteUser = async (userId: string) => {
        if (!confirm('⚠️ ATENÇÃO: Deseja excluir PERMANENTEMENTE este usuário e todos os dados dele? Esta ação não pode ser desfeita.')) return
        
        setDeletingUser(userId)
        try {
            await deleteUserAction(userId)
            setLocalUsers(prev => prev.filter(u => u.id !== userId))
            toast.success('Usuário removido da plataforma!')
        } catch (e: any) {
            toast.error('Erro ao excluir: ' + e.message)
        }
        setDeletingUser(null)
    }

    const handleSendAnnouncement = async () => {
        if (!announcement.title || !announcement.content) return toast.error('Preencha título e conteúdo')
        setSending(true)
        try {
            await saveAnnouncementAction(announcement.title, announcement.content, announcement.type)
            toast.success('Comunicado disparado!')
            setAnnouncement({ title: '', content: '', type: 'info' })
            window.location.reload()
        } catch (e: any) {
            toast.error('Erro ao disparar: ' + e.message)
        } finally {
            setSending(false)
        }
    }

    const handleDeleteAnnouncement = async (id: string) => {
        setDeletingAnnouncement(id)
        try {
            await deleteAnnouncementAction(id)
            setLocalAnnouncements(prev => prev.filter(a => a.id !== id))
            toast.success('Comunicado removido')
        } catch {
            toast.error('Erro ao remover')
        }
        setDeletingAnnouncement(null)
    }

    const handleSaveMaterial = async () => {
        if (!material.title || !material.link) return toast.error('Preencha título e link')
        setSavingMaterial(true)
        try {
            await saveMaterialAction(material.title, material.type, material.link)
            toast.success('Material adicionado!')
            setMaterial({ title: '', type: 'PDF', link: '' })
            window.location.reload()
        } catch (e: any) {
            toast.error('Erro ao salvar: ' + e.message)
        } finally {
            setSavingMaterial(false)
        }
    }

    const handleDeleteMaterial = async (id: string) => {
        setDeletingMaterial(id)
        try {
            await deleteMaterialAction(id)
            setLocalMaterials(prev => prev.filter(m => m.id !== id))
            toast.success('Material removido')
        } catch {
            toast.error('Erro ao remover')
        }
        setDeletingMaterial(null)
    }

    // Sub-componente para organizar a linha do usuário com segurança total (definido aqui para ter acesso ao escopo de AdminPanel)
    function UserTableRow({ 
        user, 
        toggling, 
        deletingUser
    }: { 
        user: any, 
        toggling: string | null, 
        deletingUser: string | null
    }) {
        const kiwifyActive = user.stripe_subscription_status === 'paid' || 
                           user.stripe_subscription_status === 'active' || 
                           user.stripe_subscription_status === 'aprovado' || 
                           user.stripe_subscription_status === 'approved'

        return (
            <tr key={user.id} className={`hover:bg-secondary/20 transition-colors ${isNoPayment(user) ? 'border-l-2 border-l-orange-500/40' : ''}`}>
                <td className="px-4 py-3.5">
                    <div className="flex items-center gap-3">
                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center text-white font-extrabold text-sm shadow-sm ${isNoPayment(user) ? 'bg-amber-500' : 'bg-teal-500'}`}>
                            {(user.name || 'U').slice(0, 2).toUpperCase()}
                        </div>
                        <div>
                            <div className="flex items-center gap-2">
                                <div className="text-sm font-extrabold text-slate-900">{user.name || 'Sem nome'}</div>
                                {isNoPayment(user) && (
                                    <span className="px-2 py-0.5 bg-amber-50 border border-amber-200 text-amber-700 text-[10px] rounded-md font-extrabold uppercase">Lead</span>
                                )}
                                {isBlockedByExpiration(user) && (
                                    <span className="px-2 py-0.5 bg-rose-50 border border-rose-200 text-rose-600 text-[10px] rounded-md font-extrabold uppercase flex items-center gap-1 animate-pulse">
                                        <Ban className="w-2.5 h-2.5" /> Expirado +48h
                                    </span>
                                )}
                            </div>
                            <div className="text-xs text-slate-500 font-medium">{user.email}</div>
                        </div>
                    </div>
                </td>
                <td className="px-4 py-3.5">
                    <div className="flex flex-col gap-1">
                        {user.is_admin ? (
                            <span className="px-2.5 py-0.5 rounded-md text-[10px] font-extrabold uppercase text-center bg-teal-600 text-white w-fit shadow-sm">
                                Acesso Admin
                            </span>
                        ) : isPaid(user) ? (
                            <span className="px-2.5 py-0.5 rounded-md text-[10px] font-extrabold uppercase text-center bg-emerald-500 text-white w-fit shadow-sm">
                                Pagante
                            </span>
                        ) : (
                            <span className="px-2.5 py-0.5 rounded-md text-[10px] font-extrabold uppercase text-center border border-amber-200 text-amber-700 bg-amber-50 w-fit">
                                Não Pagante (Lead)
                            </span>
                        )}
                        
                        {!user.is_admin && user.stripe_subscription_status && (
                            <span className={`text-[11px] font-semibold truncate ${isBlockedByExpiration(user) ? 'text-rose-600 font-bold' : 'text-slate-500'}`}>
                                Status: {user.stripe_subscription_status} {isBlockedByExpiration(user) && ' (Vencido)'}
                            </span>
                        )}
                        {user.trial_ends_at && (
                            <span className="text-[10px] text-slate-400 font-medium">
                                Vencimento: {formatDate(user.trial_ends_at)}
                            </span>
                        )}
                    </div>
                </td>
                <td className="px-4 py-3.5">
                    <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-extrabold border ${user.is_active ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-rose-50 border-rose-200 text-rose-700'}`}>
                        <div className={`w-2 h-2 rounded-full ${user.is_active ? 'bg-emerald-500 animate-pulse' : 'bg-rose-500'}`} />
                        {user.is_active ? 'ATIVO' : 'BLOQUEADO'}
                    </span>
                </td>
                <td className="px-4 py-3.5">
                    <div className="text-xs text-slate-700 font-semibold">{formatDate(user.created_at)}</div>
                </td>
                <td className="px-4 py-3.5 text-right">
                    <div className="flex items-center justify-end gap-2">
                        <button
                            onClick={() => toggleUser(user.id, user.is_active)}
                            disabled={toggling === user.id}
                            className={`h-8 px-3 rounded-xl border text-xs font-extrabold transition-all flex items-center gap-1.5 shadow-sm ${user.is_active ? 'border-rose-200 text-rose-600 hover:bg-rose-50' : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'}`}
                        >
                            {toggling === user.id ? <Loader2 className="w-3 h-3 animate-spin" /> : user.is_active ? <Ban className="w-3 h-3" /> : <CheckCircle2 className="w-3 h-3" />}
                            {user.is_active ? 'Bloquear' : 'Ativar'}
                        </button>

                        <button
                            onClick={() => deleteUser(user.id)}
                            disabled={deletingUser === user.id}
                            className="h-8 w-8 rounded-xl border border-slate-200 text-slate-400 hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50 transition-all flex items-center justify-center shadow-sm"
                            title="Excluir Permanentemente"
                        >
                            {deletingUser === user.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                        </button>
                    </div>
                </td>
            </tr>
        )
    }

    const connectedCount = instances.filter(i => i.status === 'connected').length
    const totalRevenue = localUsers.reduce((acc: number, u: any) => {
        const plan = plans.find((p: any) => p.id === u.plan_id)
        return acc + (plan?.price || 0)
    }, 0)

    return (
        <div className="p-6 space-y-6">
            {/* Header */}
            <div>
                <div className="flex items-center gap-2 mb-1">
                    <span className="px-2.5 py-0.5 bg-teal-50 border border-teal-200/80 rounded-md text-[10px] font-extrabold text-teal-700 uppercase tracking-wider">
                        Painel Administrativo
                    </span>
                </div>
                <h1 className="text-3xl font-extrabold text-slate-900 tracking-tight">Gerenciamento Master</h1>
                <p className="text-slate-500 text-sm font-medium mt-1">Controle total dos assinantes, faturamento Kiwify e configurações do sistema.</p>
            </div>

            {/* Tabs Navigation */}
            <div className="flex flex-wrap gap-2 p-1.5 bg-white rounded-2xl border border-slate-200 shadow-sm w-fit">
                <button onClick={() => setActiveTab('users')} className={`px-4 py-2.5 rounded-xl text-xs font-extrabold transition-all flex items-center gap-2 ${activeTab === 'users' ? 'bg-teal-500 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50'}`}>
                    <Users className="w-4 h-4" /> Usuários
                </button>
                <button onClick={() => setActiveTab('finance')} className={`px-4 py-2.5 rounded-xl text-xs font-extrabold transition-all flex items-center gap-2 ${activeTab === 'finance' ? 'bg-teal-500 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50'}`}>
                    <Wallet className="w-4 h-4" /> Financeiro Kiwify
                </button>
                <button onClick={() => setActiveTab('academy')} className={`px-4 py-2.5 rounded-xl text-xs font-extrabold transition-all flex items-center gap-2 ${activeTab === 'academy' ? 'bg-teal-500 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50'}`}>
                    <GraduationCap className="w-4 h-4" /> Academia
                </button>
                <button onClick={() => setActiveTab('communications')} className={`px-4 py-2.5 rounded-xl text-xs font-extrabold transition-all flex items-center gap-2 ${activeTab === 'communications' ? 'bg-teal-500 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50'}`}>
                    <Megaphone className="w-4 h-4" /> Comunicados
                </button>
            </div>

            {/* TAB: USERS */}
            {activeTab === 'users' && (
                <div className="space-y-6">
                    {/* Simplified Stats Grid */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="bg-white border border-slate-200/80 rounded-2xl p-6 shadow-sm relative overflow-hidden flex items-center justify-between">
                            <div className="flex items-center gap-4">
                                <div className="w-12 h-12 rounded-2xl bg-emerald-50 flex items-center justify-center border border-emerald-200">
                                    <CheckCircle2 className="w-6 h-6 text-emerald-600" />
                                </div>
                                <div>
                                    <h3 className="text-sm font-extrabold text-slate-900">Pagantes Confirmados</h3>
                                    <p className="text-xs text-slate-500 font-medium">Kiwify Aprovados</p>
                                </div>
                            </div>
                            <div className="text-4xl font-black text-emerald-600">{paidCount}</div>
                        </div>

                        <div className="bg-white border border-slate-200/80 rounded-2xl p-6 shadow-sm relative overflow-hidden flex items-center justify-between">
                            <div className="flex items-center gap-4">
                                <div className="w-12 h-12 rounded-2xl bg-rose-50 flex items-center justify-center border border-rose-200">
                                    <Ban className="w-6 h-6 text-rose-600" />
                                </div>
                                <div>
                                    <h3 className="text-sm font-extrabold text-slate-900">Bloqueados (Vencidos)</h3>
                                    <p className="text-xs text-slate-500 font-medium">Acesso Cortado (+48h)</p>
                                </div>
                            </div>
                            <div className="text-4xl font-black text-rose-600">{blockedByExpCount}</div>
                        </div>
                    </div>

                    {/* Users Table */}
                    <div className="bg-white border border-slate-200/80 rounded-2xl overflow-hidden shadow-sm">
                        <div className="p-5 border-b border-slate-100 flex flex-col gap-4">
                            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                                <h2 className="font-extrabold text-slate-900 text-base">👥 Gestão de Assinantes</h2>
                                <div className="relative">
                                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                                    <input
                                        value={search}
                                        onChange={(e) => setSearch(e.target.value)}
                                        placeholder="Buscar por nome ou e-mail..."
                                        className="bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-4 py-2 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/50 text-xs font-semibold w-full md:w-72"
                                    />
                                </div>
                            </div>
                            {/* Filtros em Chips Modernos */}
                            <div className="flex flex-wrap gap-2">
                                <button
                                    onClick={() => setUserFilter('all')}
                                    className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-extrabold border transition-all ${
                                        userFilter === 'all'
                                            ? 'bg-teal-500 text-white border-teal-500 shadow-sm'
                                            : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                                    }`}
                                >
                                    <Users className="w-3.5 h-3.5" />
                                    Todos
                                    <span className={`px-2 py-0.5 rounded-md text-[10px] font-black ${
                                        userFilter === 'all' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                                    }`}>{localUsers.length}</span>
                                </button>

                                <button
                                    onClick={() => setUserFilter('paid')}
                                    className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-extrabold border transition-all ${
                                        userFilter === 'paid'
                                            ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                                            : 'border-slate-200 text-emerald-700 hover:bg-emerald-50'
                                    }`}
                                >
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    💰 Pagantes
                                    <span className={`px-2 py-0.5 rounded-md text-[10px] font-black ${
                                        userFilter === 'paid' ? 'bg-white/20 text-white' : 'bg-emerald-100 text-emerald-800'
                                    }`}>{paidCount}</span>
                                </button>

                                <button
                                    onClick={() => setUserFilter('no_payment')}
                                    className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-extrabold border transition-all ${
                                        userFilter === 'no_payment'
                                            ? 'bg-amber-600 text-white border-amber-600 shadow-sm'
                                            : 'border-slate-200 text-amber-700 hover:bg-amber-50'
                                    }`}
                                >
                                    <AlertCircle className="w-3.5 h-3.5" />
                                    🎯 Leads (Não Pagantes)
                                    <span className={`px-2 py-0.5 rounded-md text-[10px] font-black ${
                                        userFilter === 'no_payment' ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-800'
                                    }`}>{noPaymentCount}</span>
                                </button>
                            </div>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full">
                                <thead>
                                    <tr className="border-b border-slate-200/80 bg-slate-50/80 text-[11px] font-extrabold text-slate-500 uppercase">
                                        <th className="text-left px-4 py-3.5 tracking-wider">Usuário</th>
                                        <th className="text-left px-4 py-3.5 tracking-wider">Assinatura</th>
                                        <th className="text-left px-4 py-3.5 tracking-wider">Status</th>
                                        <th className="text-left px-4 py-3.5 tracking-wider">Cadastro</th>
                                        <th className="text-right px-4 py-3.5 tracking-wider">Ações</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {filtered.map((user: any) => (
                                        <UserTableRow 
                                            key={user.id} 
                                            user={user} 
                                            toggling={toggling}
                                            deletingUser={deletingUser}
                                        />
                                    ))}
                                </tbody>
                            </table>
                            {filtered.length === 0 && (
                                <div className="text-center py-12">
                                    <Search className="w-10 h-10 text-slate-300 mx-auto mb-3" />
                                    <p className="text-slate-500 text-sm font-medium">Nenhum usuário encontrado na base de dados.</p>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {activeTab === 'finance' && <FinancePanel />}

            {/* TAB: ACADEMY (Materiais) */}
            {activeTab === 'academy' && (
                <div className="grid lg:grid-cols-2 gap-6 animate-slide-up">
                    <div className="gradient-card border border-border rounded-xl p-6">
                        <h2 className="font-semibold text-foreground mb-4 flex items-center gap-2">
                            <Plus className="w-5 h-5 text-primary" /> Adicionar Novo Material
                        </h2>
                        <div className="space-y-4">
                            <div>
                                <label className="text-xs text-muted-foreground mb-1 block">Título</label>
                                <input value={material.title} onChange={e => setMaterial({ ...material, title: e.target.value })} placeholder="Manual, aula de estratégia..." className="w-full bg-secondary/50 border border-border rounded-lg px-4 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary/40" />
                            </div>
                            <div>
                                <label className="text-xs text-muted-foreground mb-1 block">Link</label>
                                <input value={material.link} onChange={e => setMaterial({ ...material, link: e.target.value })} placeholder="https://..." className="w-full bg-secondary/50 border border-border rounded-lg px-4 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary/40" />
                            </div>
                            <div className="flex gap-4 items-end">
                                <div className="flex-1">
                                    <label className="text-xs text-muted-foreground mb-1 block">Tipo</label>
                                    <select value={material.type} onChange={e => setMaterial({ ...material, type: e.target.value })} className="w-full bg-secondary/50 border border-border rounded-lg px-3 py-2 text-sm text-foreground focus:outline-none">
                                        <option value="PDF">📄 PDF</option>
                                        <option value="LINK">🔗 Link Externo</option>
                                        <option value="VIDEO">🎥 Vídeo/Aula</option>
                                    </select>
                                </div>
                                <button onClick={handleSaveMaterial} disabled={savingMaterial} className="gradient-primary text-white font-bold h-10 px-6 rounded-lg text-sm flex items-center gap-2 hover:opacity-90 disabled:opacity-50">
                                    {savingMaterial ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Adicionar'}
                                </button>
                            </div>
                        </div>
                    </div>

                    <div className="gradient-card border border-border rounded-xl p-6">
                        <h2 className="font-semibold text-foreground mb-4">📚 Acervo da Academia</h2>
                        <div className="space-y-3 max-h-[400px] overflow-y-auto pr-2 custom-scrollbar">
                            {localMaterials.length === 0 ? <p className="text-center py-8 text-muted-foreground text-xs italic">Nenhum material.</p> : localMaterials.map((m: any) => (
                                <div key={m.id} className="bg-secondary/30 border border-border/50 rounded-lg p-3 flex items-start justify-between group">
                                    <div className="flex items-center gap-3">
                                        <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center">
                                            {m.type === 'PDF' ? <FileText className="w-4 h-4 text-primary" /> : <ExternalLink className="w-4 h-4 text-primary" />}
                                        </div>
                                        <div>
                                            <div className="text-xs font-bold text-foreground">{m.title}</div>
                                            <div className="text-[10px] text-muted-foreground truncate max-w-[200px]">{m.link}</div>
                                        </div>
                                    </div>
                                    <button onClick={() => handleDeleteMaterial(m.id)} disabled={deletingMaterial === m.id} className="p-1.5 text-muted-foreground hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-all opacity-0 group-hover:opacity-100">
                                        {deletingMaterial === m.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Trash2 className="w-3 h-3" />}
                                    </button>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            )}

            {/* TAB: COMMUNICATIONS (Avisos) */}
            {activeTab === 'communications' && (
                <div className="space-y-6 animate-slide-up">
                    <div className="grid lg:grid-cols-2 gap-6">
                        <div className="gradient-card border border-border rounded-xl p-6">
                            <h2 className="font-semibold text-foreground mb-4 flex items-center gap-2">
                                <Megaphone className="w-5 h-5 text-primary" /> Novo Comunicado Global
                            </h2>
                            <div className="space-y-4">
                                <div>
                                    <label className="text-xs text-muted-foreground mb-1 block">Título</label>
                                    <input value={announcement.title} onChange={e => setAnnouncement({ ...announcement, title: e.target.value })} placeholder="Título" className="w-full bg-secondary/50 border border-border rounded-lg px-4 py-2 text-sm text-foreground focus:outline-none" />
                                </div>
                                <textarea value={announcement.content} onChange={e => setAnnouncement({ ...announcement, content: e.target.value })} placeholder="Mensagem..." rows={4} className="w-full bg-secondary/50 border border-border rounded-lg px-4 py-2 text-sm text-foreground focus:outline-none" />
                                <div className="flex gap-4 items-end">
                                    <select value={announcement.type} onChange={e => setAnnouncement({ ...announcement, type: e.target.value })} className="flex-1 bg-secondary/50 border border-border rounded-lg px-3 py-2 text-sm text-foreground">
                                        <option value="info">💡 Info</option>
                                        <option value="warning">⚠️ Aviso</option>
                                        <option value="critical">⚡ Crítico</option>
                                    </select>
                                    <button onClick={handleSendAnnouncement} disabled={sending} className="gradient-primary text-white font-bold h-10 px-6 rounded-lg text-sm flex items-center gap-2">
                                        {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Disparar
                                    </button>
                                </div>
                            </div>
                        </div>

                        <div className="gradient-card border border-border rounded-xl p-6">
                            <h2 className="font-semibold text-foreground mb-4">📢 Histórico de Avisos</h2>
                            <div className="space-y-3 max-h-[400px] overflow-y-auto pr-2 custom-scrollbar">
                                {localAnnouncements.map(a => (
                                    <div key={a.id} className="bg-secondary/30 border border-border/50 rounded-lg p-3 flex justify-between items-start group">
                                        <div>
                                            <div className="text-xs font-bold text-foreground mb-1">[{a.title}] · {formatDate(a.created_at)}</div>
                                            <p className="text-xs text-muted-foreground">{a.content}</p>
                                        </div>
                                        <button onClick={() => handleDeleteAnnouncement(a.id)} disabled={deletingAnnouncement === a.id} className="p-1.5 text-muted-foreground hover:text-red-400 group-hover:opacity-100 opacity-0">
                                            <Trash2 className="w-3 h-3" />
                                        </button>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                </div>
            )}

        </div>

    )
}
