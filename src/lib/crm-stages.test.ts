import { describe, expect, it } from 'vitest'
import { DEFAULT_STAGES, MAX_CUSTOM_STAGES, isCustomStage, movePatch, newStageId, sanitizeStages, stageOf } from './crm-stages'

const custom = { id: 'c_visita01', label: 'Visita marcada' }
const withCustom = [...DEFAULT_STAGES, custom]
const hide = (...ids: string[]) => DEFAULT_STAGES.map(s => (ids.includes(s.id) ? { ...s, hidden: true } : s))

describe('em qual coluna o contato aparece', () => {
    it('sem etapa própria, segue a etiqueta da IA', () => {
        expect(stageOf({ ai_tag: 'QUENTE' }, withCustom)).toBe('INTERESSADO')
        expect(stageOf({ ai_tag: null }, withCustom)).toBe('NOVO')
    })
    it('a etapa criada pelo dono vale mais que a etiqueta', () => {
        expect(stageOf({ ai_tag: 'QUENTE', crm_stage: 'c_visita01' }, withCustom)).toBe('c_visita01')
    })
    it('etapa apagada volta para a automática', () => {
        expect(stageOf({ ai_tag: 'COMPRADOR', crm_stage: 'c_apagada1' }, withCustom)).toBe('FECHADO')
    })
    it('contato de etapa escondida aparece em atendimento (ou novo)', () => {
        expect(stageOf({ ai_tag: 'INTERESSADO' }, hide('INTERESSADO'))).toBe('ATENDIMENTO')
        expect(stageOf({ ai_tag: 'INTERESSADO' }, hide('INTERESSADO', 'ATENDIMENTO'))).toBe('NOVO')
    })
})

describe('mover um contato', () => {
    it('etapa do sistema grava a etiqueta e solta a etapa própria', () => {
        expect(movePatch('FECHADO')).toEqual({ ai_tag: 'FECHADO', crm_stage: null })
    })
    it('etapa criada não mexe na etiqueta (a IA segue igual)', () => {
        expect(movePatch('c_visita01')).toEqual({ crm_stage: 'c_visita01' })
    })
})

describe('conferência das etapas salvas', () => {
    it('sem nada salvo usa o padrão', () => {
        expect(sanitizeStages(null)).toBe(DEFAULT_STAGES)
        expect(sanitizeStages('lixo')).toBe(DEFAULT_STAGES)
    })
    it('guarda nome, ordem e etapas criadas', () => {
        const saved = [custom, { id: 'FECHADO', label: '  Atendido  ' }, ...DEFAULT_STAGES.filter(s => s.id !== 'FECHADO')]
        const out = sanitizeStages(saved)
        expect(out.slice(0, 2)).toEqual([custom, { id: 'FECHADO', label: 'Atendido' }])
        expect(out).toHaveLength(10)
    })
    it('Novo, Humano, Fechado e Perdido não podem ser escondidas', () => {
        const out = sanitizeStages(hide('NOVO', 'HUMANO', 'FECHADO', 'PERDIDO', 'PROPOSTA'))
        expect(out.filter(s => s.hidden).map(s => s.id)).toEqual(['PROPOSTA'])
    })
    it('ignora repetidas, inválidas e sem nome; recoloca as do sistema', () => {
        const out = sanitizeStages([custom, custom, { id: 'qualquer', label: 'x' }, { id: 'c_semnome1', label: ' ' }, { id: 'NOVO', label: '' }, null])
        expect(out.map(s => s.id).filter(isCustomStage)).toEqual(['c_visita01'])
        expect(out.find(s => s.id === 'NOVO')?.label).toBe('🟢 Novo Lead')
        expect(out).toHaveLength(10)
    })
    it('limita as etapas criadas', () => {
        const many = Array.from({ length: 30 }, (_, i) => ({ id: `c_extra${String(i).padStart(3, '0')}`, label: `E${i}` }))
        expect(sanitizeStages(many).filter(s => isCustomStage(s.id))).toHaveLength(MAX_CUSTOM_STAGES)
    })
    it('o código de etapa nova é válido', () => {
        for (let i = 0; i < 50; i++) expect(isCustomStage(newStageId())).toBe(true)
    })
})
