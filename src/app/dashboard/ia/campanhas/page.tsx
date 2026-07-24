'use client'

import { useState, useEffect } from 'react'
import { supabase } from '@/lib/supabase'
import { Plus, Trash2, Edit3, Save, X, Megaphone, Loader2, AlertCircle, BarChart3 } from 'lucide-react'
import Link from 'next/link'
import { toast } from 'sonner'
import { Sidebar } from '@/components/Sidebar'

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
        supabase.from('whatsapp_instances').select('id, instance_name, display_name, provider_type').or('status.eq.connected,provider_type.eq.META')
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
        }).eq('id', isEditing)

        if (error) throw error
        setCampaigns(campaigns.map(c => c.id === isEditing ? { ...c, name: newName, trigger_phrase: newTrigger, system_prompt: newPrompt, instance_id: newInstanceId } : c))
        toast.success('Campanha atualizada!')
      } else {
        const { data, error } = await supabase.from('campaigns').insert({
          name: newName,
          trigger_phrase: newTrigger,
          system_prompt: newPrompt,
          instance_id: newInstanceId,
          user_id: user?.id,
          is_active: true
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
    setIsEditing(camp.id)
    setIsAdding(true)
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
    <div className="p-8">
        <header className="flex justify-between items-center mb-8">
          <div>
            <h1 className="text-3xl font-black text-slate-900 tracking-tight">Gestão de Múltiplos Produtos</h1>
            <p className="text-slate-500 text-sm mt-1">Crie personas e prompts específicos para cada produto no mesmo WhatsApp.</p>
          </div>
          <div className="flex gap-3">
            <button 
              onClick={() => {
                  setIsEditing(null)
                  setNewName('')
                  setNewTrigger('')
                  setNewPrompt('')
                  setNewInstanceId('')
                  setIsAdding(true)
              }}
              className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-4 py-2.5 rounded-xl flex items-center gap-2 transition-all shadow-md text-sm"
            >
              <Plus size={18} />
              Nova Campanha
            </button>
            <Link 
              href="/dashboard/ia/campanhas/desempenho"
              className="bg-white hover:bg-slate-50 text-slate-700 font-semibold px-4 py-2.5 rounded-xl flex items-center gap-2 border border-slate-200 transition-all text-sm shadow-sm"
            >
              <BarChart3 size={18} className="text-emerald-600" />
              Ver Desempenho
            </Link>
          </div>
        </header>

        {isAdding && (
          <div className="bg-white border border-slate-200 p-6 rounded-2xl mb-8 animate-in fade-in slide-in-from-top-4 duration-300 shadow-sm text-slate-900">
            <h3 className="text-lg font-bold mb-4 text-emerald-600">
                {isEditing ? 'Editar Configuração do Produto' : 'Configurar Novo Produto'}
            </h3>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Nome do Produto/Persona</label>
                <input 
                  value={newName} onChange={e => setNewName(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 text-slate-900 placeholder:text-slate-400 rounded-xl p-2.5 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 outline-none text-sm"
                  placeholder="Ex: Liso Mágico"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Frase de Gatilho (Mensagem enviada pelo cliente)</label>
                <input 
                  value={newTrigger} onChange={e => setNewTrigger(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 text-slate-900 placeholder:text-slate-400 rounded-xl p-2.5 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 outline-none text-sm"
                  placeholder="Ex: Quero o Liso Mágico"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-xs font-bold text-slate-600 mb-1">Selecione o WhatsApp</label>
                <select 
                  value={newInstanceId} onChange={e => setNewInstanceId(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 text-slate-900 rounded-xl p-2.5 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 outline-none text-sm cursor-pointer"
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
              <div className="col-span-2">
                <label className="block text-xs font-bold text-slate-600 mb-1">Instrução da IA (Prompt Específico deste Produto)</label>
                <textarea 
                  value={newPrompt} onChange={e => setNewPrompt(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 text-slate-900 placeholder:text-slate-400 rounded-xl p-3 h-32 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 outline-none text-sm"
                  placeholder="Você é uma vendedora especialista no produto X. Suas regras são..."
                />
              </div>
            </div>
            <div className="flex justify-end gap-3 mt-6">
              <button onClick={() => { setIsAdding(false); setIsEditing(null); }} className="text-slate-500 hover:text-slate-800 transition-colors font-semibold text-sm">Cancelar</button>
              <button 
                onClick={handleAdd}
                className="bg-emerald-600 hover:bg-emerald-700 text-white px-6 py-2.5 rounded-xl font-bold text-sm"
              >
                {isEditing ? 'Salvar Alterações' : 'Salvar Configuração'}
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
          <div className="text-center py-20 bg-white rounded-2xl border border-dashed border-slate-300 shadow-sm">
            <Megaphone size={48} className="mx-auto mb-4 text-slate-300" />
            <p className="text-slate-500 font-medium">Nenhuma campanha multi-produto cadastrada.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {campaigns.map(camp => (
              <div key={camp.id} className="bg-white border border-slate-200 p-6 rounded-2xl shadow-sm hover:border-emerald-300 transition-all group">
                <div className="flex justify-between items-start mb-4">
                  <div>
                    <h3 className="text-xl font-black text-slate-900">{camp.name}</h3>
                    <span className="text-xs bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold px-2.5 py-1 rounded-full mt-1.5 inline-block">
                      Instância: {instances.find(i => i.id === camp.instance_id)?.display_name || 'Desconectada'}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => startEdit(camp)} className="p-2 text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 rounded-lg transition-all border border-transparent hover:border-emerald-200">
                      <Edit3 size={18} />
                    </button>
                    <button onClick={() => handleDelete(camp.id)} className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-all border border-transparent hover:border-rose-200">
                      <Trash2 size={18} />
                    </button>
                  </div>
                </div>
                
                <div className="space-y-3">
                  <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
                    <p className="text-xs uppercase text-slate-500 font-bold mb-1">Gatilho da Mensagem</p>
                    <p className="text-sm italic text-slate-800 font-medium">"{camp.trigger_phrase}"</p>
                  </div>
                  <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
                    <p className="text-xs uppercase text-slate-500 font-bold mb-1">Instrução de Venda</p>
                    <p className="text-sm text-slate-600 line-clamp-3">{camp.system_prompt}</p>
                  </div>
                </div>

                <div className="mt-5 flex items-center gap-2 text-xs text-emerald-700 bg-emerald-50 p-2.5 rounded-xl border border-emerald-200 font-semibold">
                  <AlertCircle size={14} className="text-emerald-600" />
                  <span>Ativa e monitorando mensagens.</span>
                </div>
              </div>
            ))}
          </div>
        )}
    </div>
  )
}
