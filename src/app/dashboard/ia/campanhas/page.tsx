'use client'

import { useState, useEffect } from 'react'
import { supabase } from '@/lib/supabase'
import { Plus, Trash2, Edit3, Save, X, Megaphone, Loader2, AlertCircle, BarChart3, CheckCircle2 } from 'lucide-react'
import Link from 'next/link'
import { toast } from 'sonner'
import { PageShell, PageHeader, EmptyState, cardClass, buttonClass } from '@/components/ui/page'

interface Campaign {
  id: string
  name: string
  trigger_phrase: string
  system_prompt: string
  instance_id: string
  is_active: boolean
}

interface Instance {
  id: string
  instance_name: string
  display_name: string
  provider_type?: 'EVOLUTION' | 'META'
}

export default function CampaignsPage() {
  const [campaigns, setCampaigns] = useState<Campaign[]>([])
  const [instances, setInstances] = useState<Instance[]>([])
  const [loading, setLoading] = useState(true)
  const [isEditing, setIsEditing] = useState<string | null>(null)
  
  // New Campaign Form
  const [newName, setNewName] = useState('')
  const [newTrigger, setNewTrigger] = useState('')
  const [newPrompt, setNewPrompt] = useState('')
  const [newInstanceId, setNewInstanceId] = useState('')
  const [isAdding, setIsAdding] = useState(false)
  const [newActive, setNewActive] = useState(true)
  const [togglingId, setTogglingId] = useState<string | null>(null)

  useEffect(() => {
    fetchData()
  }, [])

  async function fetchData() {
    setLoading(true)
    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return

      const [{ data: camps }, { data: insts }] = await Promise.all([
        supabase.from('campaigns').select('*').order('created_at', { ascending: false }),
        supabase.from('whatsapp_instances').select('id, instance_name, display_name, provider_type').or('status.eq.connected,provider_type.eq.META').neq('provider_type', 'INSTAGRAM')
      ])

      setCampaigns(camps || [])
      setInstances(insts || [])
    } catch (error) {
      console.error(error)
      toast.error('Erro ao carregar dados')
    } finally {
      setLoading(false)
    }
  }

  async function handleAdd() {
    if (!newName || !newTrigger || !newPrompt || !newInstanceId) {
      toast.error('Preencha todos os campos')
      return
    }

    try {
      const { data: { user } } = await supabase.auth.getUser()
      
      if (isEditing) {
        const { error } = await supabase.from('campaigns').update({
          name: newName,
          trigger_phrase: newTrigger,
          system_prompt: newPrompt,
          instance_id: newInstanceId,
          is_active: newActive,
        }).eq('id', isEditing)

        if (error) throw error
        setCampaigns(campaigns.map(c => c.id === isEditing ? { ...c, name: newName, trigger_phrase: newTrigger, system_prompt: newPrompt, instance_id: newInstanceId, is_active: newActive } : c))
        toast.success('Campanha atualizada!')
      } else {
        const { data, error } = await supabase.from('campaigns').insert({
          name: newName,
          trigger_phrase: newTrigger,
          system_prompt: newPrompt,
          instance_id: newInstanceId,
          user_id: user?.id,
          is_active: newActive
        }).select().single()

        if (error) throw error
        setCampaigns([data, ...campaigns])
        toast.success('Campanha criada com sucesso!')
      }

      setIsAdding(false)
      setIsEditing(null)
      // Reset form
      setNewName('')
      setNewTrigger('')
      setNewPrompt('')
      setNewInstanceId('')
    } catch (error) {
        console.error(error)
      toast.error('Erro ao salvar campanha')
    }
  }

  function startEdit(camp: Campaign) {
    setNewName(camp.name)
    setNewTrigger(camp.trigger_phrase)
    setNewPrompt(camp.system_prompt)
    setNewInstanceId(camp.instance_id)
    setNewActive(camp.is_active)
    setIsEditing(camp.id)
    setIsAdding(true)
  }

  /** Liga ou desliga a campanha. Desligada, a IA não usa o manual dela. */
  async function toggleActive(camp: Campaign) {
    const next = !camp.is_active
    setTogglingId(camp.id)
    try {
      const { error } = await supabase.from('campaigns').update({ is_active: next }).eq('id', camp.id)
      if (error) throw error
      setCampaigns(prev => prev.map(c => c.id === camp.id ? { ...c, is_active: next } : c))
      toast.success(next ? `Campanha "${camp.name}" ligada` : `Campanha "${camp.name}" desligada`)
    } catch (error) {
      console.error(error)
      toast.error('Não deu para mudar a campanha. Tente de novo.')
    } finally {
      setTogglingId(null)
    }
  }

  async function handleDelete(id: string) {
    if (!confirm('Tem certeza? Isso removerá as configurações deste produto.')) return
    
    try {
      const { error } = await supabase.from('campaigns').delete().eq('id', id)
      
      if (error) {
        console.error('Erro ao excluir no banco:', error)
        toast.error(`Erro ao excluir: ${error.message}`)
        return
      }

      setCampaigns(campaigns.filter(c => c.id !== id))
      toast.success('Campanha excluída com sucesso')
    } catch (error) {
      console.error('Erro catch handleDelete:', error)
      toast.error('Erro inesperado ao excluir')
    }
  }

  return (
    <PageShell>
        <PageHeader
          title="Campanhas"
          description="Um jeito de atender para cada produto, no mesmo WhatsApp. A frase que o cliente manda escolhe a campanha."
          actions={<>
            <Link href="/dashboard/ia/historico" className={buttonClass.secondary}>Histórico das regras</Link>
            <button 
              onClick={() => {
                  setIsEditing(null)
                  setNewName('')
                  setNewTrigger('')
                  setNewPrompt('')
                  setNewInstanceId('')
                  setNewActive(true)
                  setIsAdding(true)
              }}
              className={buttonClass.primary}
            >
              <Plus size={16} />
              Nova campanha
            </button>
            <Link 
              href="/dashboard/ia/campanhas/desempenho"
              className={buttonClass.secondary}
            >
              <BarChart3 size={16} className="text-emerald-600" />
              Ver desempenho
            </Link>
          </>}
        />

        {isAdding && (
          <div className={`${cardClass} p-4 sm:p-6 text-slate-900`}>
            <h3 className="text-base font-semibold mb-4 text-slate-900">
                {isEditing ? 'Editar campanha' : 'Nova campanha'}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-[13px] font-medium text-slate-700 mb-1.5">Nome do Produto/Persona</label>
                <input 
                  value={newName} onChange={e => setNewName(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 text-slate-900 placeholder:text-slate-400 rounded-lg px-3 py-2 focus:bg-white focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 outline-none text-sm"
                  placeholder="Ex: Liso Mágico"
                />
              </div>
              <div>
                <label className="block text-[13px] font-medium text-slate-700 mb-1.5">Frase de Gatilho (Mensagem enviada pelo cliente)</label>
                <input 
                  value={newTrigger} onChange={e => setNewTrigger(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 text-slate-900 placeholder:text-slate-400 rounded-lg px-3 py-2 focus:bg-white focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 outline-none text-sm"
                  placeholder="Ex: Quero o Liso Mágico"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[13px] font-medium text-slate-700 mb-1.5">Selecione o WhatsApp</label>
                <select 
                  value={newInstanceId} onChange={e => setNewInstanceId(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 text-slate-900 rounded-lg px-3 py-2 focus:bg-white focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 outline-none text-sm cursor-pointer"
                >
                  <option value="">Selecione uma instância conectada...</option>
                  {instances.map(i => (
                    <option key={i.id} value={i.id}>
                      {i.provider_type === 'META' ? '🟢 API OFICIAL: ' : '📱 '} 
                      {i.display_name || i.instance_name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[13px] font-medium text-slate-700 mb-1.5">Instrução da IA (Prompt Específico deste Produto)</label>
                <textarea 
                  value={newPrompt} onChange={e => setNewPrompt(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 text-slate-900 placeholder:text-slate-400 rounded-lg p-3 h-40 focus:bg-white focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 outline-none text-sm"
                  placeholder="Você é uma vendedora especialista no produto X. Suas regras são..."
                />
              </div>
            </div>
            <label className="mt-4 flex items-center gap-2 text-sm font-medium text-slate-700 cursor-pointer w-fit">
              <input type="checkbox" checked={newActive} onChange={e => setNewActive(e.target.checked)} className="accent-emerald-600 w-4 h-4" />
              Campanha ligada (a IA usa este manual)
            </label>
            <div className="flex justify-end items-center gap-2 mt-6 pt-4 border-t border-slate-100">
              <button onClick={() => { setIsAdding(false); setIsEditing(null); }} className="h-9 px-3 text-slate-500 hover:text-slate-800 transition-colors font-medium text-sm">Cancelar</button>
              <button 
                onClick={handleAdd}
                className={buttonClass.primary}
              >
                {isEditing ? 'Salvar alterações' : 'Salvar campanha'}
              </button>
            </div>
          </div>
        )}

        {loading ? (
          <div className="flex flex-col items-center justify-center h-64 text-slate-400">
            <Loader2 className="animate-spin mb-2 text-emerald-600" />
            Carregando campanhas...
          </div>
        ) : campaigns.length === 0 ? (
          <EmptyState icon={<Megaphone size={22} />} title="Nenhuma campanha cadastrada">
            Crie uma campanha para cada produto que você vende no mesmo WhatsApp.
          </EmptyState>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {campaigns.map(camp => (
              <div key={camp.id} className={`${cardClass} p-5 hover:border-emerald-300 transition-colors group`}>
                <div className="flex justify-between items-start mb-4">
                  <div className="min-w-0">
                    <h3 className="text-base font-semibold text-slate-900">{camp.name}</h3>
                    <div className="flex flex-wrap gap-1.5 mt-1.5">
                      <span className={`text-xs font-medium px-2 py-0.5 rounded-md inline-flex items-center gap-1.5 ${camp.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${camp.is_active ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                        {camp.is_active ? 'Ligada' : 'Desligada'}
                      </span>
                      <span className="text-xs bg-slate-100 text-slate-700 font-medium px-2 py-0.5 rounded-md">
                        Número: {instances.find(i => i.id === camp.instance_id)?.display_name || 'Desconectado'}
                      </span>
                    </div>
                  </div>
                  <div className="flex gap-1 shrink-0">
                    <button onClick={() => startEdit(camp)} title="Editar" className="p-2 text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors">
                      <Edit3 size={18} />
                    </button>
                    <button onClick={() => handleDelete(camp.id)} title="Apagar" className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors">
                      <Trash2 size={18} />
                    </button>
                  </div>
                </div>
                
                <div className="space-y-3">
                  <div className="bg-slate-50 p-3 rounded-lg">
                    <p className="text-xs text-slate-500 mb-1">Frase que ativa a campanha</p>
                    <p className="text-sm italic text-slate-800 font-medium">"{camp.trigger_phrase}"</p>
                  </div>
                  <div className="bg-slate-50 p-3 rounded-lg">
                    <p className="text-xs text-slate-500 mb-1">Instrução de venda</p>
                    <p className="text-sm text-slate-600 line-clamp-3">{camp.system_prompt}</p>
                  </div>
                </div>

                <div className={`mt-5 flex items-center justify-between gap-3 text-xs p-2.5 rounded-lg font-medium ${camp.is_active ? 'text-emerald-700 bg-emerald-50' : 'text-amber-800 bg-amber-50'}`}>
                  <span className="flex items-center gap-2">
                    {camp.is_active ? <CheckCircle2 size={14} className="text-emerald-600 shrink-0" /> : <AlertCircle size={14} className="text-amber-600 shrink-0" />}
                    {camp.is_active ? 'Ligada: a IA usa este manual com quem mandar a frase.' : 'Desligada: a IA não usa este manual enquanto estiver assim.'}
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={camp.is_active}
                    aria-label={camp.is_active ? 'Desligar campanha' : 'Ligar campanha'}
                    title={camp.is_active ? 'Desligar campanha' : 'Ligar campanha'}
                    disabled={togglingId === camp.id}
                    onClick={() => toggleActive(camp)}
                    className={`relative w-10 h-6 rounded-full transition-colors shrink-0 disabled:opacity-60 ${camp.is_active ? 'bg-emerald-600' : 'bg-slate-300'}`}
                  >
                    <span className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow transition-all ${camp.is_active ? 'right-1' : 'left-1'}`} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
    </PageShell>
  )
}
