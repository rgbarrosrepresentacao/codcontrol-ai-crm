'use client'
import { useMemo, useState } from 'react'
import { formatDistanceToNow } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { Bot, UserCheck, Phone, ChevronRight, Clock, Flame, CreditCard, MessageCircle, AlertCircle, Trash2, User, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useRouter } from 'next/navigation'

interface Contact {
    id: string
    phone: string | null
    name: string | null
    push_name: string | null
    last_message_at: string | null
    ai_tag: string | null
    lead_temperature?: number
    ai_last_action?: string
    last_stage_change_at?: string
}

interface KanbanViewProps {
    leads: any[]
    stages: CrmStage[]
    onRefresh: () => void
}

const STAGE_COLORS: Record<string, string> = {
    NOVO: 'border-emerald-500/30 bg-emerald-500/5',
    ATENDIMENTO: 'border-blue-500/30 bg-blue-500/5',
    QUALIFICADO: 'border-indigo-500/30 bg-indigo-500/5',
    INTERESSADO: 'border-orange-500/30 bg-orange-500/5',
    PROPOSTA: 'border-purple-500/30 bg-purple-500/5',
    AGUARDANDO: 'border-yellow-500/30 bg-yellow-500/5',
    HUMANO: 'border-cyan-500/30 bg-cyan-500/5',
    FECHADO: 'border-green-500/30 bg-green-500/5',
    PERDIDO: 'border-red-500/30 bg-red-500/5',
}
// cores das etapas criadas pelo dono, em rodízio
const CUSTOM_COLORS = ['border-teal-500/30 bg-teal-500/5', 'border-pink-500/30 bg-pink-500/5', 'border-sky-500/30 bg-sky-500/5', 'border-amber-500/30 bg-amber-500/5', 'border-violet-500/30 bg-violet-500/5']

import { supabase } from '@/lib/supabase'
import { CrmStage, isCustomStage, movePatch, stageOf } from '@/lib/crm-stages'
import { toast } from 'sonner'
import { ERASE_CONFIRM_TEXT, eraseCustomerData } from '@/lib/lgpd-client'


export default function KanbanView({ leads, stages, onRefresh }: KanbanViewProps) {
    const router = useRouter()
    const [selectedLead, setSelectedLead] = useState<any>(null)
    const visible = useMemo(() => {
        const custom = stages.filter(s => isCustomStage(s.id)).map(s => s.id)
        return stages.filter(s => !s.hidden).map(s => ({
            ...s,
            color: STAGE_COLORS[s.id] || CUSTOM_COLORS[custom.indexOf(s.id) % CUSTOM_COLORS.length],
        }))
    }, [stages])
    const columns = useMemo(() => {
        const groups: Record<string, any[]> = {}
        visible.forEach(s => groups[s.id] = [])

        leads.forEach(l => {
            const stage = stageOf(l, stages)
            if (groups[stage]) groups[stage].push(l)
        })

        return groups
    }, [leads, stages, visible])

    const getTemperatureColor = (temp: number = 0) => {
        if (temp > 80) return 'text-orange-500'
        if (temp > 50) return 'text-yellow-500'
        return 'text-blue-400'
    }

    const getTimeDiff = (date: string | null) => {
        if (!date) return 'Sem registro'
        try {
            return formatDistanceToNow(new Date(date), { addSuffix: true, locale: ptBR })
                .replace('aproximadamente ', '')
                .replace('há ', '')
        } catch (e) {
            return 'Data inválida'
        }
    }

    // Calcula urgência visual (Minutos)
    const getUrgencyStatus = (lastMsg: string | null) => {
        if (!lastMsg) return 'normal'
        const diff = (new Date().getTime() - new Date(lastMsg).getTime()) / (1000 * 60)
        
        if (diff > 30) return 'critical' // +30min (Vermelho)
        if (diff > 10) return 'warning'  // 10 a 30min (Amarelo)
        return 'normal' // até 10min (Verde)
    }

    const deleteLead = async (lead: any) => {
        const displayName = lead.name || lead.push_name || lead.phone || 'Contato'
        if (!confirm(ERASE_CONFIRM_TEXT(displayName))) return
        const { ok, message } = await eraseCustomerData(lead.id)
        if (ok) {
            toast.success(message)
            onRefresh()
        } else {
            toast.error(message)
        }
    }

    const toggleHumano = async (lead: any) => {
        const newTag = lead.ai_tag === 'HUMANO' ? 'INTERESSADO' : 'HUMANO'
        const { error } = await supabase.from('contacts').update({ ai_tag: newTag }).eq('id', lead.id)
        if (!error) {
            toast.success(newTag === 'HUMANO' ? 'Atendimento Humano Ativado' : 'IA Assumiu o controle')
            onRefresh()
        } else {
            toast.error('Erro ao atualizar status')
        }
    }

    const moveLeadToStage = async (lead: any, stageId: string) => {
        setSelectedLead(null)
        if (stageOf(lead, stages) === stageId) return

        const { error } = await supabase.from('contacts').update({
            ...movePatch(stageId),
            last_stage_change_at: new Date().toISOString()
        }).eq('id', lead.id)

        if (!error) {
            toast.success(`Contato movido para ${stages.find(s => s.id === stageId)?.label}`)
            onRefresh()
        } else {
            toast.error('Erro ao mover contato')
        }
    }

    const onDragStart = (e: React.DragEvent, leadId: string) => {
        e.dataTransfer.setData('leadId', leadId)
        // Efeito visual de arrastar
        const dragImage = document.getElementById(`card-${leadId}`)
        if (dragImage) {
            e.dataTransfer.setDragImage(dragImage, 10, 10)
        }
    }

    const onDrop = (e: React.DragEvent, stageId: string) => {
        e.preventDefault()
        const leadId = e.dataTransfer.getData('leadId')
        const lead = leads.find(l => l.id === leadId)
        if (lead) {
            moveLeadToStage(lead, stageId)
        }
    }


    return (
        <div className="flex gap-4 overflow-x-auto pb-6 h-[calc(100vh-280px)] min-h-[500px] scrollbar-thin scrollbar-thumb-slate-200">
            {visible.map((stage) => (
                <div key={stage.id} className="flex-shrink-0 w-80 flex flex-col gap-3">
                    {/* Header da Coluna */}
                    <div className={cn(
                        "px-3 h-10 rounded-lg border flex items-center justify-between text-[13px] sticky top-0 z-10 bg-white border-slate-200",
                        stage.color
                    )}>
                        <span className="text-slate-900 font-medium">{stage.label}</span>
                        <span className="bg-slate-100 text-slate-600 px-2 py-0.5 rounded-md text-xs font-medium tabular-nums">
                            {columns[stage.id]?.length || 0}
                        </span>
                    </div>

                    {/* Lista de Cards */}
                    <div 
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => onDrop(e, stage.id)}
                        className="flex flex-col gap-3 overflow-y-auto pr-2 min-h-[150px] rounded-xl transition-colors duration-200"
                    >

                        {columns[stage.id]?.map((lead) => {
                            const urgency = getUrgencyStatus(lead.last_message_at)
                            const displayName = lead.name || lead.push_name || lead.phone || 'Contato'
                            
                            return (
                                <div
                                    key={lead.id}
                                    id={`card-${lead.id}`}
                                    draggable
                                    onDragStart={(e) => onDragStart(e, lead.id)}
                                    className={cn(
                                        "w-full bg-white border rounded-xl p-4 text-left transition-all hover:border-emerald-300 shadow-[0_1px_2px_rgba(16,24,40,0.04)] group relative overflow-hidden cursor-grab active:cursor-grabbing",
                                        urgency === 'critical' && "border-rose-200 bg-rose-50/40",
                                        urgency === 'warning' && "border-amber-200 bg-amber-50/40",
                                        urgency === 'normal' && "border-slate-200 bg-white"
                                    )}
                                >

                                    {/* Indicador Lateral de Urgência */}
                                    <div className={cn(
                                        "absolute left-0 top-0 bottom-0 w-1",
                                        urgency === 'critical' ? "bg-rose-500" : urgency === 'warning' ? "bg-amber-500" : "bg-emerald-500"
                                    )} />

                                    <div className="flex flex-col gap-1.5 mb-2">
                                        <span className="font-medium text-sm text-slate-900 truncate">
                                            {displayName}
                                        </span>
                                        {(lead.ai_tag === 'HUMANO' || lead.ai_tag === 'ATENCAO') && stage.id !== 'HUMANO' && (
                                            <span className="self-start px-1.5 py-0.5 rounded-md border border-rose-200 bg-rose-50 text-[11px] font-medium text-rose-700">
                                                Precisa de você
                                            </span>
                                        )}
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <button 
                                                onClick={(e) => {
                                                    e.stopPropagation()
                                                    deleteLead(lead)
                                                }}
                                                className="p-1.5 rounded-lg bg-rose-50 text-rose-600 md:opacity-0 md:group-hover:opacity-100 hover:bg-rose-100 transition-all border border-rose-200"
                                                title="Excluir Contato"
                                            >
                                                <Trash2 className="w-3 h-3" />
                                            </button>
                                            <button 
                                                onClick={(e) => {
                                                    e.stopPropagation()
                                                    router.push(`/dashboard/chat?contactId=${lead.id}`)
                                                }}
                                                className="p-1.5 rounded-lg bg-emerald-50 text-emerald-700 md:opacity-0 md:group-hover:opacity-100 hover:bg-emerald-100 transition-all font-bold border border-emerald-200"
                                                title="Ir para o Chat"
                                            >
                                                <MessageCircle className="w-3 h-3" />
                                            </button>
                                            <button 
                                                onClick={(e) => {
                                                    e.stopPropagation()
                                                    toggleHumano(lead)
                                                }}
                                                className={cn(
                                                    "p-1.5 rounded-lg transition-all border",
                                                    lead.ai_tag === 'HUMANO' 
                                                    ? "bg-amber-50 text-amber-700 border-amber-200" 
                                                    : "bg-blue-50 text-blue-600 border-blue-200 md:opacity-0 md:group-hover:opacity-100"
                                                )}
                                                title={lead.ai_tag === 'HUMANO' ? 'Devolver para IA' : 'Assumir Atendimento'}
                                            >
                                                {lead.ai_tag === 'HUMANO' ? <Bot className="w-3 h-3" /> : <User className="w-3 h-3" />}
                                            </button>
                                            <button 
                                                onClick={(e) => {
                                                    e.stopPropagation()
                                                    setSelectedLead(lead)
                                                }}
                                                className="p-1.5 rounded-lg bg-slate-100 text-slate-600 md:opacity-0 md:group-hover:opacity-100 hover:bg-slate-200 transition-all border border-slate-200"
                                                title="Mover Manualmente"
                                            >
                                                <ChevronRight className="w-3 h-3" />
                                            </button>
                                            <div className="flex items-center gap-1 text-xs whitespace-nowrap text-slate-500">
                                                <Clock className="w-3 h-3 text-slate-400" />
                                                {getTimeDiff(lead.last_message_at)}
                                            </div>

                                        </div>
                                    </div>

                                    {/* Info de Inteligência */}
                                    <div className="space-y-2">
                                        {lead.ai_last_action && (
                                            <div className="text-xs text-slate-600 flex items-center gap-1.5 bg-slate-50 px-2 py-1 rounded-md">
                                                <Bot className="w-3 h-3" />
                                                <span className="truncate">{lead.ai_last_action}</span>
                                            </div>
                                        )}

                                        <div className="flex items-center justify-between mt-3">
                                            <div className="flex items-center gap-3">
                                                {/* Temperatura */}
                                                <div className={cn(
                                                    "flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-xs font-medium",
                                                    lead.lead_temperature && lead.lead_temperature > 70 ? "bg-orange-50 border-orange-200 text-orange-700" : "bg-sky-50 border-sky-200 text-sky-700"
                                                )}>
                                                    <Flame className="w-3 h-3" />
                                                    {lead.lead_temperature && lead.lead_temperature > 70 ? 'Quente' : 'Morno'}
                                                </div>

                                                {lead.phone && (
                                                    <span className="text-xs text-slate-400 flex items-center gap-1">
                                                        <Phone className="w-2.5 h-2.5" />
                                                        {lead.phone.slice(-4)}
                                                    </span>
                                                )}
                                            </div>
                                            
                                            <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-slate-600 transition-colors" />
                                        </div>
                                    </div>
                                    
                                    {/* Overlay de Resgate no Modo Caça */}
                                    {stage.id === 'AGUARDANDO' && (
                                        <div className="mt-3 pt-3 border-t border-slate-100 flex justify-end">
                                            <button 
                                                onClick={(e) => {
                                                    e.stopPropagation()
                                                    router.push(`/dashboard/chat?contactId=${lead.id}`)
                                                }}
                                                className="text-xs font-medium text-emerald-700 flex items-center gap-1 hover:underline cursor-pointer"
                                            >
                                                <AlertCircle className="w-3 h-3" />
                                                Resgatar agora
                                            </button>
                                        </div>
                                    )}
                                </div>
                            )
                        })}
                        {columns[stage.id]?.length === 0 && (
                            <div className="py-8 text-center border border-dashed border-slate-200 rounded-lg">
                                <span className="text-xs text-slate-400">Nenhum contato</span>
                            </div>
                        )}
                    </div>
                </div>
            ))}

            {/* Modal de Movimentação */}
            {selectedLead && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm">
                    <div className="w-full max-w-sm bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden animate-in fade-in zoom-in duration-200">
                        <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                            <div>
                                <h3 className="font-semibold text-sm text-slate-900">Mover contato</h3>
                                <p className="text-xs text-slate-500">
                                    {selectedLead.name || selectedLead.push_name || selectedLead.phone}
                                </p>
                            </div>
                            <button 
                                onClick={() => setSelectedLead(null)} 
                                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400 transition-colors"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        <div className="p-3 flex flex-col gap-1.5 max-h-[400px] overflow-y-auto scrollbar-thin scrollbar-thumb-slate-200">
                            <p className="text-xs text-slate-500 px-1 mb-1">Escolha a nova etapa:</p>
                            {visible.map((s) => (
                                    <button
                                        key={s.id}
                                        onClick={() => moveLeadToStage(selectedLead, s.id)}
                                        className={cn(
                                            "flex items-center justify-between shrink-0 px-3 h-10 rounded-lg border text-sm transition-colors",
                                            stageOf(selectedLead, stages) === s.id
                                            ? "border-emerald-500 bg-emerald-50 text-emerald-700"
                                            : "border-slate-200 bg-white hover:border-emerald-300 text-slate-700"
                                        )}
                                    >
                                        <span className="font-medium">{s.label}</span>
                                        {stageOf(selectedLead, stages) === s.id && (
                                            <div className="w-2 h-2 rounded-full bg-emerald-500" />
                                        )}
                                    </button>

                            ))}
                        </div>

                        <div className="p-3 border-t border-slate-100 flex gap-2">
                           <button 
                                onClick={() => setSelectedLead(null)} 
                                className="flex-1 h-9 text-sm font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors"
                            >
                                Cancelar
                            </button>
                            <button 
                                onClick={() => router.push(`/dashboard/chat?contactId=${selectedLead.id}`)} 
                                className="flex-1 h-9 text-sm font-medium rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 transition-colors flex items-center justify-center gap-2"
                            >
                                <MessageCircle className="w-3 h-3" />
                                Abrir conversa
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    )
}

