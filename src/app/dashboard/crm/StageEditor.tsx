'use client'
import { useState } from 'react'
import { ArrowDown, ArrowUp, Eye, EyeOff, Plus, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { buttonClass } from '@/components/ui/page'
import {
    CrmStage, HIDEABLE_STAGES, MAX_CUSTOM_STAGES, MAX_STAGE_LABEL, STAGE_HINTS,
    isCustomStage, newStageId, sanitizeStages,
} from '@/lib/crm-stages'

interface StageEditorProps {
    stages: CrmStage[]
    saving: boolean
    /** null = voltar ao padrão */
    onSave: (stages: CrmStage[] | null) => void
    onClose: () => void
}

const iconButton = 'p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100 disabled:opacity-30 transition-colors'

export default function StageEditor({ stages, saving, onSave, onClose }: StageEditorProps) {
    const [rows, setRows] = useState<CrmStage[]>(() => stages.map(s => ({ ...s })))
    const customCount = rows.filter(r => isCustomStage(r.id)).length
    const nameOf = (id: string) => rows.find(r => r.id === id)?.label.trim() || ''

    const update = (id: string, patch: Partial<CrmStage>) => setRows(prev => prev.map(r => (r.id === id ? { ...r, ...patch } : r)))

    const move = (index: number, step: -1 | 1) => setRows(prev => {
        const next = [...prev]
        ;[next[index], next[index + step]] = [next[index + step], next[index]]
        return next
    })

    const remove = (stage: CrmStage) => {
        if (!confirm(`Apagar a etapa "${stage.label || 'sem nome'}"? Os contatos dela voltam para a etapa automática.`)) return
        setRows(prev => prev.filter(r => r.id !== stage.id))
    }

    const save = () => {
        if (rows.some(r => isCustomStage(r.id) && !r.label.trim())) {
            toast.error('Dê um nome para a etapa nova (ou apague).')
            return
        }
        onSave(sanitizeStages(rows))
    }

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-slate-900/40 backdrop-blur-sm">
            <div className="w-full max-w-lg max-h-[90vh] flex flex-col bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-100 flex items-start justify-between gap-3">
                    <div>
                        <h3 className="font-semibold text-sm text-slate-900">Editar etapas</h3>
                        <p className="text-xs text-slate-500">Mude os nomes e a ordem, esconda o que não usa ou crie as suas.</p>
                    </div>
                    <button onClick={onClose} aria-label="Fechar" className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400">
                        <X className="w-4 h-4" />
                    </button>
                </div>

                <div className="p-3 overflow-y-auto space-y-2">
                    {rows.map((stage, index) => (
                        <div key={stage.id} className={`flex items-start gap-2 ${stage.hidden ? 'opacity-50' : ''}`}>
                            <div className="flex gap-1 pt-1">
                                <button onClick={() => move(index, -1)} disabled={index === 0} aria-label="Subir" className={iconButton}>
                                    <ArrowUp className="w-3.5 h-3.5" />
                                </button>
                                <button onClick={() => move(index, 1)} disabled={index === rows.length - 1} aria-label="Descer" className={iconButton}>
                                    <ArrowDown className="w-3.5 h-3.5" />
                                </button>
                            </div>
                            <div className="flex-1 min-w-0">
                                <input
                                    value={stage.label}
                                    maxLength={MAX_STAGE_LABEL}
                                    onChange={e => update(stage.id, { label: e.target.value })}
                                    placeholder="Nome da etapa"
                                    className="w-full h-9 px-3 rounded-lg border border-slate-200 text-sm text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
                                />
                                <p className="text-[11px] text-slate-400 mt-0.5">
                                    {isCustomStage(stage.id) ? 'Sua etapa: você coloca os contatos' : STAGE_HINTS[stage.id]}
                                    {stage.hidden && ' (escondida)'}
                                </p>
                            </div>
                            <div className="w-8 pt-1">
                                {isCustomStage(stage.id) ? (
                                    <button onClick={() => remove(stage)} aria-label="Apagar etapa" title="Apagar etapa" className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50">
                                        <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                ) : HIDEABLE_STAGES.includes(stage.id) && (
                                    <button
                                        onClick={() => update(stage.id, { hidden: !stage.hidden })}
                                        aria-label={stage.hidden ? 'Mostrar etapa' : 'Esconder etapa'}
                                        title={stage.hidden ? 'Mostrar etapa' : 'Esconder etapa'}
                                        className={iconButton}
                                    >
                                        {stage.hidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                                    </button>
                                )}
                            </div>
                        </div>
                    ))}

                    <button
                        onClick={() => setRows(prev => [...prev, { id: newStageId(), label: '' }])}
                        disabled={customCount >= MAX_CUSTOM_STAGES}
                        className="w-full h-9 flex items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 text-sm text-slate-600 hover:border-emerald-400 hover:text-emerald-700 disabled:opacity-40"
                    >
                        <Plus className="w-4 h-4" /> Nova etapa
                    </button>

                    <p className="text-xs text-slate-500 bg-slate-50 rounded-lg p-3">
                        As etapas que você criar são só para organizar: a IA continua atendendo. Se o cliente comprar, o contato vai sozinho para
                        “{nameOf('FECHADO')}”; se pedir para não receber mensagens, para “{nameOf('PERDIDO')}”. Contatos de uma etapa escondida aparecem
                        em “{nameOf(rows.find(r => r.id === 'ATENDIMENTO')?.hidden ? 'NOVO' : 'ATENDIMENTO')}”.
                    </p>
                </div>

                <div className="p-3 border-t border-slate-100 flex items-center gap-2">
                    <button
                        onClick={() => { if (confirm('Voltar ao padrão? Suas etapas são apagadas e os contatos voltam para a etapa automática.')) onSave(null) }}
                        disabled={saving}
                        className="text-xs text-slate-500 hover:text-slate-800 underline mr-auto"
                    >
                        Voltar ao padrão
                    </button>
                    <button onClick={onClose} disabled={saving} className={buttonClass.secondary}>Cancelar</button>
                    <button onClick={save} disabled={saving} className={buttonClass.primary}>{saving ? 'Salvando...' : 'Salvar'}</button>
                </div>
            </div>
        </div>
    )
}
