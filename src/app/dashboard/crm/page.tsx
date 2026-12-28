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
import StageEditor from './StageEditor'
import { CrmStage, DEFAULT_STAGES, isCustomStage, sanitizeStages, stageOf } from '@/lib/crm-stages'
import { ERASE_CONFIRM_TEXT, eraseCustomerData } from '@/lib/lgpd-client'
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
  crm_stage?: string | null
}

/** Etiquetas de quem já comprou (em qualquer etapa). */
const BOUGHT_TAGS = ['COMPRADOR', 'PEDIDO_FECHADO', 'FECHADO', 'CONVERTIDO']

export default function CRMPage() {
  const [viewMode, setViewMode] = useState<'list' | 'kanban'>('kanban')
  const [leads, setLeads] = useState<Lead[]>([])
  const [loading, setLoading] = useState(true)
  const [searchQuery, setSearchQuery] = useState('')
  const [filterStage, setFilterStage] = useState('all')
  const [stages, setStages] = useState<CrmStage[]>(DEFAULT_STAGES)
  const [userId, setUserId] = useState('')
  const [editingStages, setEditingStages] = useState(false)
  const [savingStages, setSavingStages] = useState(false)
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
      setUserId(user.id)
      setStages(sanitizeStages(prof?.crm_stages))

      // Se não for admin, a visualização Kanban é permitida (trava removida para v1.6.0)
      // setViewMode('list') // Removido: Kanban agora é o padrão para todos

      const { data: contacts, error } = await supabase
        .from('contacts')
        .select(`
          id,
          name,
          whatsapp_id,
          ai_tag,
          crm_stage,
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
        crm_stage: c.crm_stage,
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

  const saveStages = async (next: CrmStage[] | null) => {
    setSavingStages(true)
    const removed = stages.filter(s => isCustomStage(s.id) && !next?.some(n => n.id === s.id)).map(s => s.id)
    const { error } = await supabase.from('profiles').update({ crm_stages: next }).eq('id', userId)
    // contatos de etapa apagada voltam para a automática
    if (!error && removed.length) {
      await supabase.from('contacts').update({ crm_stage: null }).eq('user_id', userId).in('crm_stage', removed)
    }
    setSavingStages(false)
    if (error) return toast.error('Não consegui salvar as etapas. Tente de novo.')
    setFilterStage('all')
    setEditingStages(false)
    toast.success('Etapas salvas')
    fetchLeads()
  }

  const stageLabel = (lead: Lead) => stages.find(s => s.id === stageOf(lead, stages))?.label || ''

  const exportLeads = () => {
    const csv = [
      ['Nome', 'WhatsApp', 'Etapa', 'Tag', 'Última Mensagem', 'Data'].join(','),
      ...leads.map(l => [
        l.name,
        l.whatsapp_id,
        `"${stageLabel(l).replace(/"/g, '""')}"`,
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
      const matchesStage = filterStage === 'all' || stageOf(lead, stages) === filterStage
      return matchesSearch && matchesStage
    })
  }, [leads, searchQuery, filterStage, stages])

  const stats = useMemo(() => ({
    total: leads.length,
    hot: leads.filter(l => l.ai_tag === 'QUENTE').length,
    converted: leads.filter(l => BOUGHT_TAGS.includes(l.ai_tag)).length,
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
          <button onClick={() => setEditingStages(true)} disabled={loading} className={buttonClass.secondary}>
            <Settings2 className="w-4 h-4 text-slate-500" />
            Editar etapas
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
            value={filterStage}
            onChange={(e) => setFilterStage(e.target.value)}
            className="px-3 h-9 flex-1 md:flex-none bg-white text-slate-900 border border-slate-200 rounded-lg focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none text-sm cursor-pointer"
          >
            <option value="all" className="bg-white text-slate-900">Todas as etapas</option>
            {stages.filter(s => !s.hidden).map(s => (
              <option key={s.id} value={s.id} className="bg-white text-slate-900">{s.label}</option>
            ))}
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
          <KanbanView leads={filteredLeads} stages={stages} onRefresh={fetchLeads} />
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
                          <p className="text-xs text-slate-500 font-medium">{lead.whatsapp_id.endsWith('@instagram') ? 'Direct do Instagram' : lead.whatsapp_id.replace('@s.whatsapp.net', '')}</p>
                        </div>
                      </div>
                    </td>
                    <td className="p-4">
                      <StageBadge lead={lead} label={stageLabel(lead)} />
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
                            if (!confirm(ERASE_CONFIRM_TEXT(lead.name || 'Contato'))) return
                            const { ok, message } = await eraseCustomerData(lead.id)
                            if (ok) {
                              toast.success(message)
                              fetchLeads()
                            } else {
                              toast.error(message)
                            }
                          }}
                          className="p-2 bg-rose-50 hover:bg-rose-100 rounded-lg text-rose-600 transition-all border border-rose-200" 
                          title="Apagar dados da cliente"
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

      {editingStages && (
        <StageEditor stages={stages} saving={savingStages} onSave={saveStages} onClose={() => setEditingStages(false)} />
      )}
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

/** Detalhe que o nome da etapa sozinho não mostra. */
const TAG_NOTES: Record<string, string> = {
  HUMANO: 'com uma pessoa',
  ATENCAO: 'precisa de atenção',
  OPT_OUT: 'não quer mensagens',
  SEM_COBERTURA: 'fora da área de entrega',
}

function StageBadge({ lead, label }: { lead: Lead, label: string }) {
  const note = TAG_NOTES[lead.ai_tag]
  return (
    <div className="flex flex-col items-start gap-1">
      <span className="px-2 py-0.5 rounded-md text-xs font-medium border whitespace-nowrap bg-slate-50 text-slate-700 border-slate-200">
        {label}
      </span>
      {note && <span className="text-[11px] text-slate-500">{note}</span>}
    </div>
  )
}
