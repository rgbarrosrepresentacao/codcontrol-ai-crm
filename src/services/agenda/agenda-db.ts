/**
 * Agenda no banco: carregar para o atendimento e fazer o que a IA pediu pelos marcadores.
 * Marcar passa pela função agenda_marcar (trava a agenda da conta: nunca dois no mesmo horário).
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { phoneKey } from '@/services/whatsapp/rules'
import {
    atWall, normalizeSettings, sameSlot, serviceMinutes, slotOf, slotProblem, suggestSlots,
    type AgendaAction, type AgendaChange, type AgendaSettings, type Appointment, type Slot, type SlotProblem,
} from './agenda'

export interface Agenda {
    settings: AgendaSettings
    /** Do ontem até o fim do período aberto, sem os cancelados. */
    appointments: Appointment[]
    /** Horários futuros marcados desta cliente. */
    upcoming: Appointment[]
}

/** Agenda ligada? Desligada, sem tabela ou com erro = null (o atendimento segue como antes). */
export async function loadAgenda(db: SupabaseClient, userId: string, contactId: string | null, phone: string | null = null, now: Date = new Date()): Promise<Agenda | null> {
    try {
        const { data: row, error } = await db.from('agenda_settings').select('*').eq('user_id', userId).maybeSingle()
        if (error || !row?.enabled) return null
        const settings = normalizeSettings(row)
        const { data: rows, error: rowsErr } = await db.from('appointments')
            .select('id, starts_at, ends_at, status, contact_id, customer_name, phone, service')
            .eq('user_id', userId).neq('status', 'cancelado')
            .gt('ends_at', new Date(now.getTime() - 86_400_000).toISOString())
            .lt('starts_at', new Date(now.getTime() + (settings.max_days_ahead + 2) * 86_400_000).toISOString())
            .order('starts_at').limit(2000)
        if (rowsErr) return null
        const appointments = (rows || []) as Appointment[]
        // Horários dela: pela conversa ou pelo WhatsApp que o dono anotou ao marcar na mão.
        const key = phoneKey(phone)
        const upcoming = appointments.filter(a => a.status === 'marcado' && new Date(a.starts_at) > now
            && ((!!contactId && a.contact_id === contactId) || (!!key && phoneKey(a.phone) === key)))
        return { settings, appointments, upcoming }
    } catch (err) {
        console.warn('[AGENDA] Falha ao carregar a agenda:', err instanceof Error ? err.message : err)
        return null
    }
}

/** A pessoa tem horário futuro marcado? (pela conversa ou pelo WhatsApp anotado à mão) */
export async function hasUpcomingBooking(db: SupabaseClient, userId: string, contactId: string, phone: string | null, now: Date = new Date()): Promise<boolean> {
    const { data, error } = await db.from('appointments').select('contact_id, phone')
        .eq('user_id', userId).eq('status', 'marcado').gt('starts_at', now.toISOString()).limit(1000)
    if (error) return false
    const key = phoneKey(phone)
    return (data || []).some(a => a.contact_id === contactId || (!!key && phoneKey(a.phone) === key))
}

export interface AgendaOutcome {
    done: AgendaChange[]
    failure: { problem: SlotProblem; wanted: Slot; suggestions: Slot[] } | null
}

export interface AgendaPerson { contactId: string | null; name: string | null; phone: string }

export interface BookingRequest {
    contactId: string | null
    name: string | null
    phone: string
    service: string | null
    start: Date
    end: Date
    capacity: number
    /** Horário antigo que sai no mesmo passo (remarcação). */
    replaceId: string | null
}

/** Onde a agenda grava. O "Testar minha IA" usa uma que não grava nada. */
export interface AgendaStore {
    /** Devolve o id, ou null quando o horário não está mais livre. */
    book: (req: BookingRequest) => Promise<string | null>
    cancel: (id: string) => Promise<void>
}

export function agendaStore(db: SupabaseClient, userId: string): AgendaStore {
    return {
        async book(req) {
            const { data, error } = await db.rpc('agenda_marcar', {
                p_user_id: userId,
                p_contact_id: req.contactId,
                p_customer_name: req.name,
                p_phone: req.phone,
                p_service: req.service,
                p_starts: req.start.toISOString(),
                p_ends: req.end.toISOString(),
                p_capacity: req.capacity,
                p_replace: req.replaceId,
            })
            if (error) throw new Error(error.message)
            return data ? String(data) : null
        },
        async cancel(id) {
            const { error } = await db.from('appointments').update({ status: 'cancelado', updated_at: new Date().toISOString() })
                .eq('id', id).eq('user_id', userId)
            if (error) throw new Error(error.message)
        },
    }
}

export const dryStore: AgendaStore = {
    book: async req => `teste-${req.start.getTime()}`,
    cancel: async () => {},
}

/** Os horários "de mentira" do teste, que voltam do navegador: só o que tem o formato certo. */
export function testBookings(value: unknown): Appointment[] {
    return (Array.isArray(value) ? value : [])
        .filter((a): a is Appointment => !!a && typeof a.id === 'string' && !Number.isNaN(Date.parse(a.starts_at)) && !Number.isNaN(Date.parse(a.ends_at)))
        .slice(0, 10)
        .map(a => ({
            id: a.id, starts_at: a.starts_at, ends_at: a.ends_at, status: 'marcado' as const,
            service: typeof a.service === 'string' ? a.service.slice(0, 100) : null,
            customer_name: typeof a.customer_name === 'string' ? a.customer_name.slice(0, 100) : null,
        }))
}

/** O pedido de um horário dá certo? (sem gravar; usado também no "Testar minha IA") */
export function checkAction(agenda: Agenda, action: AgendaAction, now: Date): { change: AgendaChange | null; target: Appointment | null; minutes: number; failure: AgendaOutcome['failure'] } {
    const { settings, appointments, upcoming } = agenda
    const none = { change: null, target: null, minutes: 0, failure: null }
    // O horário dela que está sendo trocado ou desmarcado (se ela só tem um, é esse).
    const findMine = (slot: Slot) => upcoming.find(a => sameSlot(slotOf(a.starts_at), slot)) ?? (upcoming.length === 1 ? upcoming[0] : null)

    // Ela tem horários, mas nenhum bate com o que a IA citou: pergunta qual, sem mexer em nada.
    const which = (slot: Slot) => ({ ...none, failure: { problem: 'qual' as const, wanted: slot, suggestions: upcoming.map(a => slotOf(a.starts_at)) } })

    if (action.kind === 'desmarcar') {
        const target = findMine(action.slot)
        if (!target) return upcoming.length ? which(action.slot) : none
        return { ...none, target, change: { kind: 'desmarcado', slot: slotOf(target.starts_at), service: target.service ?? null, name: target.customer_name ?? null } }
    }

    const wanted = action.kind === 'agendar' ? action.slot : action.to
    // Já está marcado exatamente nesse horário (a IA repetiu o marcador): nada a fazer.
    if (upcoming.some(a => sameSlot(slotOf(a.starts_at), wanted))) return none
    const target = action.kind === 'remarcar' ? findMine(action.from) : null
    if (action.kind === 'remarcar' && !target && upcoming.length) return which(action.from)
    const service = action.kind === 'agendar' ? action.service || null : target?.service ?? null
    const minutes = target
        ? Math.round((new Date(target.ends_at).getTime() - new Date(target.starts_at).getTime()) / 60_000)
        : serviceMinutes(settings, service)
    const problem = slotProblem(settings, appointments, wanted, minutes, now, target?.id)
    if (problem) {
        return { ...none, minutes, failure: { problem, wanted, suggestions: suggestSlots(settings, appointments, wanted, minutes, now, 3, target?.id) } }
    }
    const name = (action.kind === 'agendar' ? action.name : target?.customer_name) || null
    return {
        target, minutes, failure: null,
        change: target
            ? { kind: 'remarcado', slot: wanted, from: slotOf(target.starts_at), service, name }
            : { kind: 'novo', slot: wanted, service, name },
    }
}

export async function applyAgendaActions(store: AgendaStore, agenda: Agenda, actions: AgendaAction[], who: AgendaPerson, now: Date = new Date()): Promise<AgendaOutcome> {
    const done: AgendaChange[] = []
    for (const action of actions) {
        const { change, target, minutes, failure } = checkAction(agenda, action, now)
        if (failure) return { done, failure }
        if (!change) continue

        if (change.kind === 'desmarcado') {
            await store.cancel(target!.id)
            agenda.appointments = agenda.appointments.filter(a => a.id !== target!.id)
            agenda.upcoming = agenda.upcoming.filter(a => a.id !== target!.id)
            done.push({ ...change, name: change.name || who.name })
            continue
        }

        const name = change.name || who.name
        const start = atWall(change.slot.date, change.slot.time)
        const end = new Date(start.getTime() + minutes * 60_000)
        const id = await store.book({
            contactId: who.contactId, name, phone: who.phone, service: change.service,
            start, end, capacity: agenda.settings.capacity, replaceId: target?.id ?? null,
        })
        if (!id) {
            // Alguém marcou o mesmo horário agora há pouco.
            const taken = [...agenda.appointments, { id: 'agora', starts_at: start.toISOString(), ends_at: end.toISOString(), status: 'bloqueado' as const }]
            return { done, failure: { problem: 'ocupado', wanted: change.slot, suggestions: suggestSlots(agenda.settings, taken, change.slot, minutes, now, 3, target?.id) } }
        }
        const saved: Appointment = { id, starts_at: start.toISOString(), ends_at: end.toISOString(), status: 'marcado', contact_id: who.contactId, customer_name: name, service: change.service }
        agenda.appointments = [...agenda.appointments.filter(a => a.id !== target?.id), saved]
        agenda.upcoming = [...agenda.upcoming.filter(a => a.id !== target?.id), saved]
        done.push({ ...change, name })
    }
    return { done, failure: null }
}
