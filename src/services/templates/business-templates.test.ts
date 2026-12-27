import { describe, it, expect } from 'vitest'
import { BUSINESS_TEMPLATES, templateById } from './business-templates'
import { scriptAsksCep } from '@/services/whatsapp/sale-mode'
import { isBookingScript, ownerCallFrom, ownerCallText } from '@/services/whatsapp/ask-owner'
import { takeDeliveryMarkers } from '@/services/delivery/delivery-chat'

const full = (id: string) => {
    const t = templateById(id)!
    return t.build(Object.fromEntries(t.fields.map(f => [f.id, f.placeholder])))
}

describe('modelos prontos por tipo de negócio', () => {
    it('tem os 4 tipos, com nome obrigatório e exemplos para testar', () => {
        expect(BUSINESS_TEMPLATES.map(t => t.id)).toEqual(['loja', 'salao', 'clinica', 'grafica'])
        for (const t of BUSINESS_TEMPLATES) {
            expect(t.fields.find(f => f.id === 'nome')?.required).toBe(true)
            expect(t.tests.length).toBeGreaterThan(0)
        }
        expect(templateById('nada')).toBeNull()
    })

    it('campo vazio não vira linha (nada de "undefined" nem rótulo sozinho)', () => {
        for (const t of BUSINESS_TEMPLATES) {
            const text = t.build({ nome: 'Teste' })
            expect(text).not.toContain('undefined')
            expect(text).not.toMatch(/^- [^:\n]+:\s*$/m)
            expect(text).not.toMatch(/\n{3,}/)
        }
    })

    it('não fala em CEP (senão o atendimento consultaria CEP)', () => {
        for (const t of BUSINESS_TEMPLATES) expect(scriptAsksCep(full(t.id))).toBe(false)
    })

    it('cada linha digitada vira um item, sem marcador repetido', () => {
        const text = templateById('salao')!.build({ nome: 'Bella', servicos: '- Corte R$ 50\n\n• Escova R$ 40', horario: 'ter a sáb' })
        expect(text).toContain('SERVIÇOS E PREÇOS\n- Corte R$ 50\n- Escova R$ 40')
    })

    it('salão e clínica anotam pedido de horário; loja e gráfica não', () => {
        expect(isBookingScript(full('salao'))).toBe(true)
        expect(isBookingScript(full('clinica'))).toBe(true)
        expect(isBookingScript(full('loja'))).toBe(false)
        expect(isBookingScript(full('grafica'))).toBe(false)
        expect(templateById('grafica')!.saleMode).toBe('orcamento')
        expect(full('clinica')).toContain('192')
    })
})

describe('pedido de horário (salão e clínica)', () => {
    it('o marcador da IA vira aviso de pedido de horário', () => {
        const marks = takeDeliveryMarkers('Anotei! Vou confirmar esse horário com a equipe.\n[AVISAR_DONO: PEDIDO DE HORÁRIO - Corte, sábado 14h, Ana]')
        expect(marks.text).not.toContain('AVISAR_DONO')
        const call = ownerCallFrom(marks, marks.text, { booking: true })!
        const alert = ownerCallText({ ...call, name: 'Ana', phone: '5598900000000', question: 'sábado 14h', chatUrl: null })
        expect(alert).toContain('📅 *Pedido de horário*')
        expect(alert).toContain('🗓️ *Pedido:* Corte, sábado 14h, Ana')
        expect(alert).toContain('confirme o horário')
    })

    it('se a IA esquecer o marcador, o aviso ainda sai', () => {
        const none = { alert: null, handoff: null }
        expect(ownerCallFrom(none, 'Anotei! Vou confirmar esse horário com a equipe.', { booking: true })?.reason).toBe('PEDIDO DE HORÁRIO')
        expect(ownerCallFrom(none, 'Vou confirmar com a equipe o horário de funcionamento.', { booking: true })?.reason).not.toBe('PEDIDO DE HORÁRIO')
        expect(ownerCallFrom(none, 'Anotei! Vou confirmar esse horário com a equipe.')?.reason).not.toBe('PEDIDO DE HORÁRIO')
    })
})
