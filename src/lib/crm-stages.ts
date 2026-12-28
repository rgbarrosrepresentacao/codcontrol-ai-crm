/**
 * Etapas do CRM que o dono pode mudar.
 * As 9 do sistema recebem os contatos sozinhas, pela etiqueta que a IA grava (ai_tag).
 * As que o dono cria servem só para organizar: o contato é colocado à mão (contacts.crm_stage)
 * e a IA continua atendendo igual.
 */
import { mapTagToStage } from './lead-stages'

export interface CrmStage { id: string; label: string; hidden?: boolean }

export const DEFAULT_STAGES: CrmStage[] = [
    { id: 'NOVO', label: '🟢 Novo Lead' },
    { id: 'ATENDIMENTO', label: '🤖 Em Atendimento (IA)' },
    { id: 'QUALIFICADO', label: '🧠 Qualificado' },
    { id: 'INTERESSADO', label: '🔥 Interessado' },
    { id: 'PROPOSTA', label: '💰 Proposta Enviada' },
    { id: 'AGUARDANDO', label: '🕒 Aguardando Resposta' },
    { id: 'HUMANO', label: '👤 Atend. Humano' },
    { id: 'FECHADO', label: '✅ Fechado' },
    { id: 'PERDIDO', label: '❌ Perdido' },
]

/** O que o sistema coloca em cada etapa (aparece na hora de mudar o nome). */
export const STAGE_HINTS: Record<string, string> = {
    NOVO: 'Contato que acabou de chegar',
    ATENDIMENTO: 'Conversando com a IA',
    QUALIFICADO: 'A IA viu que tem perfil de compra',
    INTERESSADO: 'Mostrou interesse',
    PROPOSTA: 'Recebeu preço, proposta ou link',
    AGUARDANDO: 'A conversa parou esperando o cliente',
    HUMANO: 'Precisa de uma pessoa',
    FECHADO: 'Comprou',
    PERDIDO: 'Desistiu, sem entrega ou não quer mensagens',
}

/** Etiqueta gravada ao mover um contato para uma etapa do sistema. */
export const STAGE_TO_TAG: Record<string, string> = {
    NOVO: 'NOVO_LEAD',
    ATENDIMENTO: 'EM_ATENDIMENTO',
    QUALIFICADO: 'QUALIFICADO',
    INTERESSADO: 'INTERESSADO',
    PROPOSTA: 'PROPOSTA_ENVIADA',
    AGUARDANDO: 'AGUARDANDO_RESPOSTA',
    HUMANO: 'HUMANO',
    FECHADO: 'FECHADO',
    PERDIDO: 'PERDIDO',
}

/** Só estas podem ser escondidas: Novo, Humano, Fechado e Perdido ficam sempre. */
export const HIDEABLE_STAGES = ['ATENDIMENTO', 'QUALIFICADO', 'INTERESSADO', 'PROPOSTA', 'AGUARDANDO']
export const MAX_CUSTOM_STAGES = 10
export const MAX_STAGE_LABEL = 40

export const isCustomStage = (id: string) => /^c_[a-z0-9]{6,12}$/.test(id)

export const newStageId = () => `c_${Math.random().toString(36).slice(2, 10).padEnd(8, '0')}`

/** Confere o que veio do banco (ou vai para ele): nada inválido ou repetido, as do sistema sempre presentes. */
export function sanitizeStages(raw: unknown): CrmStage[] {
    if (!Array.isArray(raw)) return DEFAULT_STAGES
    const out: CrmStage[] = []
    let custom = 0
    for (const item of raw) {
        const { id, label, hidden } = (item || {}) as Partial<CrmStage>
        if (typeof id !== 'string' || out.some(s => s.id === id)) continue
        const system = DEFAULT_STAGES.find(s => s.id === id)
        const name = typeof label === 'string' ? label.trim().slice(0, MAX_STAGE_LABEL) : ''
        if (system) {
            const hide = hidden === true && HIDEABLE_STAGES.includes(id)
            out.push({ id, label: name || system.label, ...(hide ? { hidden: true } : {}) })
        } else if (isCustomStage(id) && name && custom < MAX_CUSTOM_STAGES) {
            custom++
            out.push({ id, label: name })
        }
    }
    // etapa do sistema que faltar entra no lugar padrão
    DEFAULT_STAGES.forEach((system, index) => {
        if (!out.some(s => s.id === system.id)) out.splice(Math.min(index, out.length), 0, { ...system })
    })
    return out
}

/** Em qual coluna o contato aparece. */
export function stageOf(contact: { ai_tag?: string | null; crm_stage?: string | null }, stages: CrmStage[]): string {
    const manual = contact.crm_stage
    if (manual && isCustomStage(manual) && stages.some(s => s.id === manual)) return manual

    const automatic = mapTagToStage(contact.ai_tag)
    const isHidden = (id: string) => stages.some(s => s.id === id && s.hidden)
    if (!isHidden(automatic)) return automatic
    return isHidden('ATENDIMENTO') ? 'NOVO' : 'ATENDIMENTO'
}

/** O que gravar no contato ao movê-lo. Etapa criada pelo dono não mexe na etiqueta da IA. */
export function movePatch(stageId: string): { ai_tag?: string; crm_stage: string | null } {
    if (isCustomStage(stageId)) return { crm_stage: stageId }
    return { ai_tag: STAGE_TO_TAG[stageId], crm_stage: null }
}
