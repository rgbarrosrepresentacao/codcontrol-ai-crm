'use client'

import React, { useState, useEffect, useCallback, useMemo } from 'react'
import { supabase } from '@/lib/supabase'
import { 
  Users, 
  Search, 
  MessageSquare, 
  TrendingUp, 
  Filter, 
  MoreVertical, 
  UserPlus, 
  Download, 
  Calendar, 
  Clock,
  LayoutGrid,
  List as ListIcon,
  RefreshCcw,
  Sparkles,
  Zap,
  Settings2,
  Lock,
  MessageCircle,
  Eye,
  Trash2,
  ChevronRight,
  ShieldAlert,
  Bot,
  User,
  Pause,
  Play
} from 'lucide-react'
import { toast } from 'sonner'
import KanbanView from './KanbanView'
import { PageShell, PageHeader, cardClass, buttonClass } from '@/components/ui/page'

import { useRouter } from 'next/navigation'

interface Lead {
  id: string
  name: string
  whatsapp_id: string
  ai_tag: string
  last_message: string
  last_message_at: string
  status: string
  temperature?: 'hot' | 'warm' | 'cold'
  intent?: string
  confidence?: number
  last_interaction?: string
  funnel_stage?: string
}

export default function CRMPage() {
  const [viewMode, setViewMode] = useState<'list' | 'kanban'>('kanban')
  const [leads, setLeads] = useState<Lead[]>([])
  const [loading, setLoading] = useState(true)
  const [searchQuery, setSearchQuery] = useState('')
  const [filterTag, setFilterTag] = useState('all')
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [profile, setProfile] = useState<any>(null)
  const router = useRouter()
  


  const fetchLeads = useCallback(async () => {
    try {
      setLoading(true)
      
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return

      // Obter perfil para checar admin
      const { data: prof } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', user.id)
        .single()
      
      setProfile(prof)

      // Se não for admin, a visualização Kanban é permitida (trava removida para v1.6.0)
      // setViewMode('list') // Removido: Kanban agora é o padrão para todos

      const { data: contacts, error } = await supabase
        .from('contacts')
        .select(`
          id,
          name,
          whatsapp_id,
          ai_tag,
          created_at,
          conversations (
            last_message,
            last_message_at,
            status
          )
        `)
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })

      if (error) throw error

      const formattedLeads: Lead[] = contacts.map((c: any) => ({
        id: c.id,
        name: c.name || 'Sem Nome',
        whatsapp_id: c.whatsapp_id,
        ai_tag: c.ai_tag || 'NOVO',
        last_message: c.conversations?.[0]?.last_message || 'Nenhuma mensagem',
        last_message_at: c.conversations?.[0]?.last_message_at || c.created_at || '',
        status: c.conversations?.[0]?.status || 'open'
      }))

      setLeads(formattedLeads)
    } catch (error: any) {
      toast.error('Erro ao carregar leads: ' + error.message)
    } finally {
      setLoading(false)
    }
  }, [supabase])

  useEffect(() => {
    fetchLeads()
  }, [fetchLeads])

  const analyzeLeads = async () => {
    try {
      setIsRefreshing(true)
      const res = await fetch('/api/crm/analyze', { method: 'POST' })
      const data = await res.json()
      
      if (data.success) {
        toast.success(`Análise concluída: ${data.processed} leads atualizados`)
        fetchLeads()
      } else {
        throw new Error(data.error)
      }
    } catch (error: any) {
      toast.error('Erro na análise: ' + error.message)
    } finally {
      setIsRefreshing(false)
    }
  }

  const exportLeads = () => {
    const csv = [
      ['Nome', 'WhatsApp', 'Tag', 'Última Mensagem', 'Data'].join(','),
      ...leads.map(l => [
        l.name,
        l.whatsapp_id,
        l.ai_tag,
        `"${l.last_message.replace(/"/g, '""')}"`,
        l.last_message_at
      ].join(','))
    ].join('\n')

    const blob = new Blob([csv], { type: 'text/csv' })
    const url = window.URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `leads-crm-${new Date().toISOString().split('T')[0]}.csv`
    a.click()
  }

  const filteredLeads = useMemo(() => {
    return leads.filter(lead => {
      const matchesSearch = lead.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
                          lead.whatsapp_id.includes(searchQuery)
      const matchesTag = filterTag === 'all' || lead.ai_tag === filterTag
      return matchesSearch && matchesTag
    })
  }, [leads, searchQuery, filterTag])

  const stats = useMemo(() => ({
    total: leads.length,
    hot: leads.filter(l => l.ai_tag === 'QUENTE').length,
    converted: leads.filter(l => l.ai_tag === 'CONVERTIDO' || l.ai_tag === 'FECHADO').length,
    waiting: leads.filter(l => l.ai_tag === 'AGUARDANDO_RESPOSTA').length
  }), [leads])

  return (
    <PageShell wide>
      <PageHeader
        title="CRM"
        description="Todos os seus contatos, separados pela etapa da venda. A IA marca cada um conforme a conversa."
        actions={<>
          <button onClick={analyzeLeads} disabled={isRefreshing} className={buttonClass.primary}>
            {isRefreshing ? <RefreshCcw className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            Reclassificar com IA
          </button>
          <button onClick={exportLeads} className={buttonClass.secondary}>
            <Download className="w-4 h-4 text-slate-500" />
            Exportar
          </button>
        </>}
      />

      {/* Cards de Métricas */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard 
          label="Contatos" 
          value={stats.total} 
          icon={<Users />}
          color="blue"
        />
        <MetricCard 
          label="Quentes" 
          value={stats.hot} 
          icon={<Zap />}
          color="orange"
        />
        <MetricCard 
          label="Esperando resposta" 
          value={stats.waiting} 
          icon={<Clock />}
          color="purple"
        />
        <MetricCard 
          label="Compraram" 
          value={stats.converted} 
          icon={<TrendingUp />}
          color="emerald"
        />
      </div>

      {/* Toolbar de Filtros */}
      <div className={`${cardClass} p-3 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3`}>
        <div className="relative w-full md:w-96">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            type="text"
            placeholder="Buscar por nome ou WhatsApp..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-10 pr-4 h-9 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none transition-all placeholder:text-slate-400 text-slate-900 text-sm"
          />
        </div>

        <div className="flex items-center gap-3 w-full md:w-auto">
          <div className="flex items-center bg-slate-100 p-0.5 rounded-lg">
            <button
              onClick={() => setViewMode('kanban')}
              className={`flex items-center gap-2 px-3 h-8 rounded-md text-sm font-medium transition-colors ${
                viewMode === 'kanban' 
                ? 'bg-white text-slate-900 shadow-sm' 
                : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <LayoutGrid className="w-4 h-4 text-emerald-600" />
              Etapas
            </button>
            <button
              onClick={() => setViewMode('list')}
              className={`flex items-center gap-2 px-3 h-8 rounded-md text-sm font-medium transition-colors ${
                viewMode === 'list' 
                ? 'bg-white text-slate-900 shadow-sm' 
                : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ListIcon className="w-4 h-4 text-emerald-600" />
              Lista
            </button>
          </div>

          <select
            value={filterTag}
            onChange={(e) => setFilterTag(e.target.value)}
            className="px-3 h-9 flex-1 md:flex-none bg-white text-slate-900 border border-slate-200 rounded-lg focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none text-sm cursor-pointer"
          >
            <option value="all" className="bg-white text-slate-900">Todas as etapas</option>
            <option value="NOVO" className="bg-white text-slate-900">Novo</option>
            <option value="AGUARDANDO_RESPOSTA" className="bg-white text-slate-900">Aguardando Resposta</option>
            <option value="INTERESSADO" className="bg-white text-slate-900">Interessado</option>
            <option value="QUENTE" className="bg-white text-slate-900">Quente</option>
            <option value="CONVERTIDO" className="bg-white text-slate-900">Convertido</option>
            <option value="PERDIDO" className="bg-white text-slate-900">Perdido</option>
            <option value="LEAD_FRIO" className="bg-white text-slate-900">Lead Frio</option>
            <option value="HUMANO" className="bg-white text-slate-900">Humano</option>
          </select>
        </div>
      </div>

      {/* Main Content */}
      <div className="min-h-[400px]">
        {loading ? (
          <div className="flex items-center justify-center h-64">
            <div className="flex flex-col items-center gap-3">
              <RefreshCcw className="w-6 h-6 text-emerald-600 animate-spin" />
              <p className="text-slate-400 text-sm">Carregando contatos...</p>
            </div>
          </div>
        ) : viewMode === 'kanban' ? (
          <KanbanView leads={filteredLeads} onRefresh={fetchLeads} />
        ) : (
          <div className={`${cardClass} overflow-hidden overflow-x-auto`}>
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200">
                  <th className="px-4 py-3 text-xs font-medium text-slate-500">Contato</th>
                  <th className="px-4 py-3 text-xs font-medium text-slate-500">Etapa</th>
                  <th className="px-4 py-3 text-xs font-medium text-slate-500">Última mensagem</th>
                  <th className="px-4 py-3 text-xs font-medium text-slate-500">Data</th>
                  <th className="px-4 py-3 text-xs font-medium text-slate-500">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLeads.map((lead) => (
                  <tr key={lead.id} className="hover:bg-slate-50 transition-colors group">
                    <td className="p-4">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-emerald-50 flex items-center justify-center shrink-0">
                          <User className="w-[18px] h-[18px] text-emerald-600" />
                        </div>
                        <div>
                          <p className="font-medium text-slate-900 group-hover:text-emerald-700 transition-colors">{lead.name}</p>
                          <p className="text-xs text-slate-500 font-medium">{lead.whatsapp_id.replace('@s.whatsapp.net', '')}</p>
                        </div>
                      </div>
                    </td>
                    <td className="p-4">
                      <TagBadge tag={lead.ai_tag} />
                    </td>
                    <td className="p-4">
                      <p className="text-sm text-slate-700 truncate max-w-[200px]" title={lead.last_message}>
                        {lead.last_message}
                      </p>
                    </td>
                    <td className="p-4">
                      <div className="flex flex-col gap-0.5">
                        <p className="text-xs text-slate-900 font-semibold">
                          {lead.last_message_at ? new Date(lead.last_message_at).toLocaleDateString('pt-BR') : '-'}
                        </p>
                        <p className="text-xs text-slate-400">
                          {lead.last_message_at ? new Date(lead.last_message_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : ''}
                        </p>
                      </div>
                    </td>
                    <td className="p-4">
                      <div className="flex items-center gap-2">
                        <button 
                          onClick={() => router.push(`/dashboard/chat?contactId=${lead.id}`)}
                          className="p-2 bg-slate-100 hover:bg-slate-200 rounded-lg text-slate-600 hover:text-slate-900 transition-all border border-slate-200" 
                          title="Ver Conversa"
                        >
                          <MessageSquare className="w-4 h-4" />
                        </button>
                        <button 
                          onClick={async () => {
                            const newTag = lead.ai_tag === 'HUMANO' ? 'INTERESSADO' : 'HUMANO'
                            const { error } = await supabase.from('contacts').update({ ai_tag: newTag }).eq('id', lead.id)
                            if (!error) {
                              toast.success(newTag === 'HUMANO' ? 'Atendimento Humano Ativado' : 'IA Assumiu o controle')
                              fetchLeads()
                            }
                          }}
                          className={`p-2 rounded-lg transition-all border ${
                            lead.ai_tag === 'HUMANO' 
                            ? 'bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100' 
                            : 'bg-slate-100 hover:bg-slate-200 text-slate-600 border-slate-200'
                          }`}
                          title={lead.ai_tag === 'HUMANO' ? 'Devolver para IA' : 'Assumir Atendimento'}
                        >
                          {lead.ai_tag === 'HUMANO' ? <Bot className="w-4 h-4 text-amber-700" /> : <User className="w-4 h-4 text-slate-600" />}
                        </button>
                        <button 
                          onClick={async () => {
                            if (!confirm(`Tem certeza que deseja excluir o contato "${lead.name}"? Isso apagará todo o histórico permanentemente.`)) return
                            const { error } = await supabase.from('contacts').delete().eq('id', lead.id)
                            if (!error) {
                              toast.success('Contato excluído')
                              fetchLeads()
                            } else {
                              toast.error('Erro ao excluir: ' + error.message)
                            }
                          }}
                          className="p-2 bg-rose-50 hover:bg-rose-100 rounded-lg text-rose-600 transition-all border border-rose-200" 
                          title="Excluir Contato"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            
            {filteredLeads.length === 0 && (
              <div className="p-12 text-center">
                <div className="w-16 h-16 bg-slate-100 rounded-full flex items-center justify-center mx-auto mb-4 border border-slate-200">
                  <Search className="w-8 h-8 text-slate-400" />
                </div>
                <p className="text-slate-500 font-medium">Nenhum lead encontrado com os filtros atuais.</p>
              </div>
            )}
          </div>
        )}
      </div>

    </PageShell>
  )
}

function MetricCard({ label, value, icon, color }: { label: string, value: number, icon: React.ReactNode, color: string }) {
  const colors: Record<string, string> = {
    blue: 'bg-sky-50 border-sky-100 text-sky-600',
    orange: 'bg-orange-50 border-orange-100 text-orange-600',
    purple: 'bg-violet-50 border-violet-100 text-violet-600',
    emerald: 'bg-emerald-50 border-emerald-100 text-emerald-600'
  }

  return (
    <div className={`${cardClass} p-4 sm:p-5`}>
      <div className="flex items-center gap-2.5 mb-3">
        <div className={`w-8 h-8 rounded-lg border flex items-center justify-center [&>svg]:w-4 [&>svg]:h-4 ${colors[color]}`}>
          {icon}
        </div>
        <span className="text-[13px] font-medium text-slate-600">{label}</span>
      </div>
      <div className="text-2xl sm:text-[28px] font-semibold text-slate-900 tracking-tight tabular-nums">{value}</div>
    </div>
  )
}

function TagBadge({ tag }: { tag: string }) {
  const configs: Record<string, { label: string, color: string }> = {
    'NOVO': { label: 'Novo', color: 'bg-blue-50 text-blue-700 border-blue-200' },
    'QUENTE': { label: 'Quente', color: 'bg-orange-50 text-orange-700 border-orange-200' },
    'INTERESSADO': { label: 'Interessado', color: 'bg-amber-50 text-amber-700 border-amber-200' },
    'CONVERTIDO': { label: 'Convertido', color: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
    'FECHADO': { label: 'Fechado', color: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
    'AGUARDANDO_RESPOSTA': { label: 'Aguardando', color: 'bg-purple-50 text-purple-700 border-purple-200' },
    'LEAD_FRIO': { label: 'Lead Frio', color: 'bg-cyan-50 text-cyan-700 border-cyan-200' },
    'PERDIDO': { label: 'Perdido', color: 'bg-gray-50 text-gray-700 border-gray-200' },
    'HUMANO': { label: 'Humano', color: 'bg-rose-50 text-rose-700 border-rose-200' },
    'OPT_OUT': { label: 'Não quer msgs', color: 'bg-gray-50 text-gray-700 border-gray-200' },
    'SEM_COBERTURA': { label: 'Fora da área de entrega', color: 'bg-orange-50 text-orange-700 border-orange-200' },
    'ATENCAO': { label: 'Atenção', color: 'bg-rose-50 text-rose-700 border-rose-200' },
    'COMPRADOR': { label: 'Comprador', color: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
    'MORNO': { label: 'Morno', color: 'bg-yellow-50 text-yellow-700 border-yellow-200' },
    'FRIO': { label: 'Frio', color: 'bg-cyan-50 text-cyan-700 border-cyan-200' }
  }

  const config = configs[tag] || configs['NOVO']

  return (
    <span className={`px-2 py-0.5 rounded-md text-xs font-medium border whitespace-nowrap ${config.color}`}>
      {config.label}
    </span>
  )
}
