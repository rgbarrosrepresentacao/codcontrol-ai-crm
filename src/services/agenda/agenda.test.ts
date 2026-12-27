import { describe, it, expect, vi } from 'vitest'
import {
    agendaContext, atWall, bookingFailedReply, claimsUnmarked, freeStarts, freeWindows, normalizeSettings,
    serviceMinutes, slotProblem, suggestSlots, takeAgendaMarkers, wallClock, type AgendaSettings, type Appointment,
} from './agenda'
import { applyAgendaActions, testBookings, type Agenda, type AgendaStore } from './agenda-db'

// Segunda, 04/01/2027, 10h.
const now = atWall('2027-01-04', '10:00')

const settings: AgendaSettings = {
    enabled: true,
    hours: { '1': [['09:00', '12:00'], ['13:00', '18:00']], '2': [['09:00', '12:00'], ['13:00', '18:00']], '6': [['09:00', '13:00']] },
    services: [{ name: 'Corte feminino', minutes: 30 }, { name: 'Coloração', minutes: 120 }],
    slot_minutes: 30,
    capacity: 1,
    min_notice_minutes: 60,
    max_days_ahead: 30,
}

const appt = (id: string, date: string, from: string, to: string, over: Partial<Appointment> = {}): Appointment =>
    ({ id, starts_at: atWall(date, from).toISOString(), ends_at: atWall(date, to).toISOString(), status: 'marcado', ...over })

describe('agenda: horários livres', () => {
    it('arruma o JSON do banco e ignora faixa torta', () => {
        const s = normalizeSettings({ enabled: true, hours: { 1: [['18:00', '09:00'], ['09:00', '12:00'], ['x', 'y']] }, services: [{ name: ' Corte ', minutes: '45' }, { name: '' }], slot_minutes: 1, capacity: 999 })
        expect(s.hours['1']).toEqual([['09:00', '12:00']])
        expect(s.services).toEqual([{ name: 'Corte', minutes: 45 }])
        expect(s.slot_minutes).toBe(5)
        expect(s.capacity).toBe(50)
        expect(wallClock(atWall('2027-01-02', '23:30'))).toEqual({ date: '2027-01-02', time: '23:30' })
    })

    it('diz por que um horário não dá', () => {
        const p = (date: string, time: string, minutes = 30, appts: Appointment[] = []) => slotProblem(settings, appts, { date, time }, minutes, now)
        expect(p('2027-01-04', '14:00')).toBeNull()
        expect(p('2027-01-04', '12:00')).toBe('fechado') // almoço
        expect(p('2027-01-04', '14:15')).toBe('fechado') // fora do passo
        expect(p('2027-01-04', '17:00', 120)).toBe('fechado') // não cabe até fechar
        expect(p('2027-01-03', '14:00')).toBe('passou')
        expect(p('2027-01-06', '14:00')).toBe('fechado') // quarta sem horário
        expect(p('2027-01-04', '10:30')).toBe('em_cima') // menos de 1 h
        expect(p('2027-02-20', '10:00')).toBe('longe')
        expect(p('2027-01-04', '14:00', 30, [appt('a', '2027-01-04', '14:00', '14:30')])).toBe('ocupado')
        expect(p('2027-01-04', '13:30', 60, [appt('a', '2027-01-04', '14:00', '14:30')])).toBe('ocupado')
        expect(p('2027-01-04', '14:30', 30, [appt('a', '2027-01-04', '14:00', '14:30')])).toBeNull()
        expect(p('2027-01-04', '14:00', 30, [appt('a', '2027-01-04', '14:00', '14:30', { status: 'cancelado' })])).toBeNull()
        expect(p('2027-01-04', '14:00', 30, [appt('b', '2027-01-04', '13:00', '18:00', { status: 'bloqueado' })])).toBe('ocupado')
    })

    it('com 2 atendendo ao mesmo tempo, só enche no terceiro', () => {
        const two = { ...settings, capacity: 2 }
        const one = [appt('a', '2027-01-04', '14:00', '14:30')]
        const slot = { date: '2027-01-04', time: '14:00' }
        expect(slotProblem(two, one, slot, 30, now)).toBeNull()
        expect(slotProblem(two, [...one, appt('b', '2027-01-04', '14:00', '15:00')], slot, 30, now)).toBe('ocupado')
        // Dois horários em sequência não somam: nunca há 2 ao mesmo tempo.
        const seq = [appt('a', '2027-01-04', '14:00', '14:30'), appt('b', '2027-01-04', '14:30', '15:00')]
        expect(slotProblem(two, seq, slot, 60, now)).toBeNull()
    })

    it('janelas livres juntam os vizinhos e pulam o que está em cima da hora', () => {
        expect(freeWindows(settings, [appt('a', '2027-01-04', '14:00', '15:00')], '2027-01-04', now))
            .toEqual([['11:00', '12:00'], ['13:00', '14:00'], ['15:00', '18:00']])
        expect(freeStarts(settings, [], '2027-01-09', 120, now)).toEqual(['09:00', '09:30', '10:00', '10:30', '11:00'])
    })

    it('duração pelo nome do serviço, mesmo incompleto', () => {
        expect(serviceMinutes(settings, 'coloracao')).toBe(120)
        expect(serviceMinutes(settings, 'Corte')).toBe(30)
        expect(serviceMinutes(settings, 'unha')).toBe(30)
    })

    it('sugere perto do pedido; dia cheio, o próximo com vaga', () => {
        const busy = [appt('a', '2027-01-04', '14:00', '14:30')]
        expect(suggestSlots(settings, busy, { date: '2027-01-04', time: '14:00' }, 30, now).map(s => s.time)).toEqual(['13:00', '13:30', '14:30'])
        expect(suggestSlots(settings, [], { date: '2027-01-06', time: '14:00' }, 30, now)[0].date).toBe('2027-01-09')
    })

    it('o texto da IA mostra os livres, os dela e como marcar', () => {
        const mine = appt('a', '2027-01-05', '09:00', '09:30', { service: 'Corte feminino', contact_id: 'c1' })
        const text = agendaContext({ settings, appointments: [mine], upcoming: [mine], now })
        expect(text).toContain('hoje, segunda, 04/01 [2027-01-04]: 11:00 às 12:00 e 13:00 às 18:00')
        expect(text).toContain('domingo, 10/01 [2027-01-10]: fechado')
        expect(text).toContain('ESTA pessoa já tem: terça, 05/01 às 9h (Corte feminino) [2027-01-05 09:00]')
        expect(text).toContain('[AGENDAR: AAAA-MM-DD HH:MM | serviço | nome]')
    })
})

describe('agenda: marcadores da IA', () => {
    it('lê marcar, remarcar e desmarcar, e tira da mensagem', () => {
        const r = takeAgendaMarkers('Prontinho, marquei!\n[AGENDAR: 2027-01-09 10:00 | Corte feminino | Ana Lima]\n[REMARCAR: 2027-01-05 09:00 -> 09/01 14h30]\n[DESMARCAR: 12/01 9h]', now)
        expect(r.text).toBe('Prontinho, marquei!')
        expect(r.actions).toEqual([
            { kind: 'agendar', slot: { date: '2027-01-09', time: '10:00' }, service: 'Corte feminino', name: 'Ana Lima' },
            { kind: 'remarcar', from: { date: '2027-01-05', time: '09:00' }, to: { date: '2027-01-09', time: '14:30' } },
            { kind: 'desmarcar', slot: { date: '2027-01-12', time: '09:00' } },
        ])
    })

    it('marcador torto some da mensagem sem fazer nada', () => {
        const r = takeAgendaMarkers('Ok [AGENDAR: amanhã | corte]', now)
        expect(r).toEqual({ text: 'Ok', actions: [] })
    })

    it('reconhece quando a IA diz que marcou', () => {
        expect(claimsUnmarked('Prontinho, marquei para sábado!', [])).toBe(true)
        expect(claimsUnmarked('Seu horário está marcado 😊', [])).toBe(true)
        expect(claimsUnmarked('Quer deixar marcado para sábado?', [])).toBe(false)
        expect(claimsUnmarked('Ainda não está marcado.', [])).toBe(false)
        expect(claimsUnmarked('Se quiser deixar agendado, me diz o nome.', [])).toBe(false)
        expect(claimsUnmarked('Tenho livre às 14h.', [])).toBe(false)
    })

    it('resposta pronta quando o horário não dá', () => {
        expect(bookingFailedReply('ocupado', [{ date: '2027-01-09', time: '10:00' }, { date: '2027-01-09', time: '10:30' }]))
            .toBe('Ops, esse horário já está preenchido 😕 Tenho livre: sábado, 09/01 às 10h ou 10h30. Qual você prefere?')
        expect(bookingFailedReply('longe', [])).toContain('Me diz outro dia')
    })
})

describe('agenda: fazer o que a IA pediu', () => {
    const agenda = (upcoming: Appointment[] = [], others: Appointment[] = []): Agenda => ({ settings, appointments: [...upcoming, ...others], upcoming })
    const who = { contactId: 'c1', name: 'Ana', phone: '5598900000000' }

    function fakeStore(id: string | null = 'novo-id') {
        const book = vi.fn<AgendaStore['book']>(async () => id)
        const cancel = vi.fn<AgendaStore['cancel']>(async () => {})
        return { store: { book, cancel }, book, cancel }
    }

    it('marca pelo banco com a duração do serviço', async () => {
        const { store, book } = fakeStore()
        const r = await applyAgendaActions(store, agenda(), [{ kind: 'agendar', slot: { date: '2027-01-09', time: '10:00' }, service: 'Coloração', name: '' }], who, now)
        expect(r.done).toEqual([{ kind: 'novo', slot: { date: '2027-01-09', time: '10:00' }, service: 'Coloração', name: 'Ana' }])
        expect(book).toHaveBeenCalledWith(expect.objectContaining({ start: atWall('2027-01-09', '10:00'), end: atWall('2027-01-09', '12:00'), replaceId: null, capacity: 1 }))
    })

    it('horário ocupado não chega no banco e devolve sugestões', async () => {
        const { store, book } = fakeStore()
        const busy = appt('x', '2027-01-09', '10:00', '10:30', { contact_id: 'outra' })
        const r = await applyAgendaActions(store, agenda([], [busy]), [{ kind: 'agendar', slot: { date: '2027-01-09', time: '10:00' }, service: 'Corte', name: 'Ana' }], who, now)
        expect(book).not.toHaveBeenCalled()
        expect(r.failure?.problem).toBe('ocupado')
        expect(r.failure?.suggestions.map(s => s.time)).not.toContain('10:00')
    })

    it('perdeu a vaga no último segundo: o banco recusa e sugere outra', async () => {
        const { store } = fakeStore(null)
        const r = await applyAgendaActions(store, agenda(), [{ kind: 'agendar', slot: { date: '2027-01-09', time: '10:00' }, service: 'Corte', name: 'Ana' }], who, now)
        expect(r.done).toEqual([])
        expect(r.failure?.suggestions.map(s => s.time)).not.toContain('10:00')
    })

    it('marcador repetido de um horário que ela já tem não marca de novo', async () => {
        const { store, book } = fakeStore()
        const mine = appt('a', '2027-01-09', '10:00', '10:30', { contact_id: 'c1' })
        const r = await applyAgendaActions(store, agenda([mine]), [{ kind: 'agendar', slot: { date: '2027-01-09', time: '10:00' }, service: 'Corte', name: 'Ana' }], who, now)
        expect(book).not.toHaveBeenCalled()
        expect(r).toEqual({ done: [], failure: null })
    })

    it('remarca trocando o antigo (e desmarca)', async () => {
        const { store, book, cancel } = fakeStore()
        const mine = appt('a', '2027-01-09', '10:00', '10:30', { contact_id: 'c1', service: 'Corte feminino', customer_name: 'Ana' })
        const mineAgenda = agenda([mine])
        const moved = await applyAgendaActions(store, mineAgenda, [{ kind: 'remarcar', from: { date: '2027-01-09', time: '10:00' }, to: { date: '2027-01-09', time: '11:00' } }], who, now)
        expect(moved.done[0]).toMatchObject({ kind: 'remarcado', from: { time: '10:00' }, slot: { time: '11:00' }, service: 'Corte feminino' })
        expect(book).toHaveBeenCalledWith(expect.objectContaining({ replaceId: 'a' }))
        const gone = await applyAgendaActions(store, mineAgenda, [{ kind: 'desmarcar', slot: { date: '2027-01-09', time: '11:00' } }], who, now)
        expect(gone.done[0].kind).toBe('desmarcado')
        expect(cancel).toHaveBeenCalledWith('novo-id')
        expect(mineAgenda.upcoming).toEqual([])
    })

    it('horários do teste que voltam do navegador são conferidos', () => {
        expect(testBookings([{ id: 'teste-1', starts_at: now.toISOString(), ends_at: now.toISOString() }, { id: 5 }, null])).toHaveLength(1)
        expect(testBookings('x')).toEqual([])
    })
})

describe('agenda: serviços escritos nas instruções', () => {
    it('pega só a lista de serviços dos modelos', async () => {
        const { servicesFromInstructions } = await import('./agenda')
        const { templateById } = await import('@/services/templates/business-templates')
        const text = templateById('salao')!.build({ nome: 'Bella', servicos: 'Corte feminino - R$ 50\nEscova: R$ 40\nBarba R$ 30', endereco: 'Rua A - Centro', regras: 'não atrasar' })
        expect(servicesFromInstructions(text)).toEqual(['Corte feminino', 'Escova', 'Barba'])
        expect(servicesFromInstructions(templateById('salao')!.build({ nome: 'Bella' }))).toEqual([])
    })
})

describe('agenda: troca ou desmarcação sem marcador', () => {
    const mine = [{ id: 'a', starts_at: atWall('2027-01-09', '14:30').toISOString(), ends_at: atWall('2027-01-09', '15:00').toISOString(), status: 'marcado' as const }]

    it('falar do horário que ela já tem é verdade', async () => {
        const { claimsUnmarked } = await import('./agenda')
        expect(claimsUnmarked('Sim, Joana! Seu corte está marcado para sábado, às 14h30, e leva 30 minutos.', mine)).toBe(false)
        expect(claimsUnmarked('Está tudo marcado, te espero!', mine)).toBe(false)
        expect(claimsUnmarked('Se precisar desmarcar, é só avisar.', mine)).toBe(false)
    })

    it('dizer que trocou, desmarcou ou marcou outro horário sem marcador é pego', async () => {
        const { claimsUnmarked } = await import('./agenda')
        expect(claimsUnmarked('Claro! Remarquei seu corte para sábado às 16h.', mine)).toBe(true)
        expect(claimsUnmarked('Passei seu horário das 14h30 para as 16h.', mine)).toBe(true)
        expect(claimsUnmarked('Prontinho, cancelei seu horário.', mine)).toBe(true)
        expect(claimsUnmarked('Marquei também para sua irmã às 9h!', mine)).toBe(true)
    })

    it('com dois horários e nenhum batendo, pergunta qual em vez de criar um terceiro', async () => {
        const { checkAction } = await import('./agenda-db')
        const two = [...mine, { ...mine[0], id: 'b', starts_at: atWall('2027-01-09', '16:00').toISOString(), ends_at: atWall('2027-01-09', '16:30').toISOString() }]
        const { DEFAULT_SETTINGS } = await import('./agenda')
        const agenda = { settings: { ...DEFAULT_SETTINGS, enabled: true }, appointments: two, upcoming: two }
        const now = atWall('2027-01-08', '10:00')
        for (const action of [
            { kind: 'desmarcar' as const, slot: { date: '2027-01-09', time: '11:00' } },
            { kind: 'remarcar' as const, from: { date: '2027-01-09', time: '11:00' }, to: { date: '2027-01-09', time: '10:00' } },
        ]) {
            const r = checkAction(agenda, action, now)
            expect(r.change).toBeNull()
            expect(r.failure?.problem).toBe('qual')
            expect(bookingFailedReply(r.failure!.problem, r.failure!.suggestions)).toContain('14h30 ou 16h')
        }
    })

    it('o que a IA ia fazer vira um texto para o dono', async () => {
        const { actionDetails } = await import('./agenda')
        expect(actionDetails({ kind: 'agendar', slot: { date: '2027-01-09', time: '14:00' }, service: 'Corte', name: 'Joana' })).toBe('marcar sábado, 09/01 às 14h - Corte - Joana')
    })
})
