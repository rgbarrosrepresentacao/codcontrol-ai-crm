/**
 * Agenda: horários livres e os marcadores com que a IA marca, remarca e desmarca.
 * Funções puras (sem banco), para testar. Os horários são o relógio da loja em
 * America/Sao_Paulo (sem horário de verão desde 2019: sempre -03:00).
 */
import { TIMEZONE_BR } from '@/services/whatsapp/rules'
import { foldText } from '@/services/logistics/coverage'

export interface AgendaService { name: string; minutes: number }
/** Dia da semana ("0" = domingo) → faixas de funcionamento. */
export type WeekHours = Record<string, [string, string][]>

export interface AgendaSettings {
    enabled: boolean
    hours: WeekHours
    services: AgendaService[]
    slot_minutes: number
    capacity: number
    min_notice_minutes: number
    max_days_ahead: number
}

export type AppointmentStatus = 'marcado' | 'concluido' | 'faltou' | 'cancelado' | 'bloqueado'

export interface Appointment {
    id: string
    starts_at: string
    ends_at: string
    status: AppointmentStatus
    contact_id?: string | null
    customer_name?: string | null
    phone?: string | null
    service?: string | null
}

export interface Slot { date: string; time: string }

export const DEFAULT_SETTINGS: AgendaSettings = {
    enabled: false,
    hours: {
        '1': [['09:00', '18:00']], '2': [['09:00', '18:00']], '3': [['09:00', '18:00']],
        '4': [['09:00', '18:00']], '5': [['09:00', '18:00']], '6': [['09:00', '13:00']],
    },
    services: [],
    slot_minutes: 30,
    capacity: 1,
    min_notice_minutes: 60,
    max_days_ahead: 30,
}

const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado']
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5))
const toTime = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`
const clamp = (v: unknown, min: number, max: number, fallback: number) => {
    const n = Math.round(Number(v))
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback
}

/** O que veio do banco (JSON livre) vira uma configuração válida. */
export function normalizeSettings(row: Record<string, unknown> | null | undefined): AgendaSettings {
    if (!row) return { ...DEFAULT_SETTINGS }
    const hours: WeekHours = {}
    const rawHours = (row.hours || {}) as Record<string, unknown>
    for (let d = 0; d < 7; d++) {
        const list = Array.isArray(rawHours[d]) ? (rawHours[d] as unknown[]) : []
        const valid = list
            .filter((r): r is [string, string] => Array.isArray(r) && TIME.test(String(r[0])) && TIME.test(String(r[1])) && String(r[0]) < String(r[1]))
            .map(r => [r[0], r[1]] as [string, string])
            .sort((a, b) => a[0].localeCompare(b[0]))
        if (valid.length) hours[d] = valid
    }
    const services = (Array.isArray(row.services) ? row.services : [])
        .map(s => ({ name: String((s as AgendaService)?.name || '').trim(), minutes: clamp((s as AgendaService)?.minutes, 5, 600, 30) }))
        .filter(s => s.name)
    return {
        enabled: row.enabled === true,
        hours,
        services,
        slot_minutes: clamp(row.slot_minutes, 5, 240, 30),
        capacity: clamp(row.capacity, 1, 50, 1),
        min_notice_minutes: clamp(row.min_notice_minutes, 0, 10080, 60),
        max_days_ahead: clamp(row.max_days_ahead, 1, 180, 30),
    }
}

/* ─── Datas no relógio da loja ──────────────────────────────────────────── */

export function wallClock(date: Date): Slot {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: TIMEZONE_BR, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(date)
    const get = (type: string) => parts.find(p => p.type === type)?.value || ''
    return { date: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour')}:${get('minute')}` }
}

export const atWall = (date: string, time: string) => new Date(`${date}T${time}:00-03:00`)

export function addDays(date: string, days: number): string {
    const [y, m, d] = date.split('-').map(Number)
    return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

export const weekdayOf = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay()

export const slotOf = (iso: string): Slot => wallClock(new Date(iso))
export const sameSlot = (a: Slot, b: Slot) => a.date === b.date && a.time === b.time

export const dayLabel = (date: string) => `${DIAS[weekdayOf(date)]}, ${date.slice(8, 10)}/${date.slice(5, 7)}`
export const timeLabel = (time: string) => `${Number(time.slice(0, 2))}h${time.slice(3, 5) === '00' ? '' : time.slice(3, 5)}`
export const slotLabel = (slot: Slot) => `${dayLabel(slot.date)} às ${timeLabel(slot.time)}`

/* ─── Disponibilidade ───────────────────────────────────────────────────── */

const BUSY: AppointmentStatus[] = ['marcado', 'concluido', 'faltou']
const span = (a: Appointment) => [new Date(a.starts_at).getTime(), new Date(a.ends_at).getTime()] as const

/** Bloqueio do dono no intervalo, ou já tem gente demais ao mesmo tempo. */
function isTaken(appointments: Appointment[], start: number, end: number, capacity: number, ignoreId?: string): boolean {
    const overlapping = appointments.filter(a => {
        if (a.id === ignoreId || a.status === 'cancelado') return false
        const [s, e] = span(a)
        return s < end && e > start
    })
    if (overlapping.some(a => a.status === 'bloqueado')) return true
    const busy = overlapping.filter(a => BUSY.includes(a.status)).map(span)
    // Mesma conta do banco (agenda_marcar): o maior número ao mesmo tempo dentro do intervalo.
    const points = [start, ...busy.map(([s]) => s).filter(s => s > start && s < end)]
    const max = Math.max(0, ...points.map(t => busy.filter(([s, e]) => s <= t && e > t).length))
    return max >= capacity
}

/** 'qual' = ela tem mais de um horário e não deu para saber qual trocar ou desmarcar. */
export type SlotProblem = 'fechado' | 'passou' | 'em_cima' | 'longe' | 'ocupado' | 'qual'

export function slotProblem(settings: AgendaSettings, appointments: Appointment[], slot: Slot, minutes: number, now: Date, ignoreId?: string): SlotProblem | null {
    if (!TIME.test(slot.time)) return 'fechado'
    const start = atWall(slot.date, slot.time).getTime()
    if (!Number.isFinite(start)) return 'fechado'
    if (start <= now.getTime()) return 'passou'
    if (start - now.getTime() < settings.min_notice_minutes * 60_000) return 'em_cima'
    if (slot.date > addDays(wallClock(now).date, settings.max_days_ahead)) return 'longe'
    const from = toMin(slot.time)
    const step = settings.slot_minutes
    const open = (settings.hours[String(weekdayOf(slot.date))] || [])
        .some(([a, b]) => from >= toMin(a) && from + minutes <= toMin(b) && (from - toMin(a)) % step === 0)
    if (!open) return 'fechado'
    return isTaken(appointments, start, start + minutes * 60_000, settings.capacity, ignoreId) ? 'ocupado' : null
}

export function freeStarts(settings: AgendaSettings, appointments: Appointment[], date: string, minutes: number, now: Date, ignoreId?: string): string[] {
    const out: string[] = []
    for (const [a, b] of settings.hours[String(weekdayOf(date))] || []) {
        for (let t = toMin(a); t + minutes <= toMin(b); t += settings.slot_minutes) {
            const time = toTime(t)
            if (!slotProblem(settings, appointments, { date, time }, minutes, now, ignoreId)) out.push(time)
        }
    }
    return out
}

/** Até `count` opções parecidas com o que ela pediu: no mesmo dia; senão, no próximo dia com vaga. */
export function suggestSlots(settings: AgendaSettings, appointments: Appointment[], wanted: Slot, minutes: number, now: Date, count = 3, ignoreId?: string): Slot[] {
    const today = wallClock(now).date
    const last = addDays(today, settings.max_days_ahead)
    let date = wanted.date < today || wanted.date > last ? today : wanted.date
    const target = TIME.test(wanted.time) ? toMin(wanted.time) : 0
    for (; date <= last; date = addDays(date, 1)) {
        const free = freeStarts(settings, appointments, date, minutes, now, ignoreId)
        if (!free.length) continue
        const chosen = date === wanted.date
            ? [...free].sort((x, y) => Math.abs(toMin(x) - target) - Math.abs(toMin(y) - target)).slice(0, count).sort()
            : free.slice(0, count)
        return chosen.map(time => ({ date, time }))
    }
    return []
}

/** Janelas livres do dia (passos de slot_minutes), juntando os vizinhos: [["09:00","12:00"]]. */
export function freeWindows(settings: AgendaSettings, appointments: Appointment[], date: string, now: Date): [string, string][] {
    const step = settings.slot_minutes
    const earliest = now.getTime() + settings.min_notice_minutes * 60_000
    const windows: [number, number][] = []
    for (const [a, b] of settings.hours[String(weekdayOf(date))] || []) {
        for (let t = toMin(a); t < toMin(b); t += step) {
            const end = Math.min(t + step, toMin(b))
            const start = atWall(date, toTime(t)).getTime()
            if (start <= now.getTime() || start < earliest) continue
            if (isTaken(appointments, start, start + (end - t) * 60_000, settings.capacity)) continue
            const last = windows[windows.length - 1]
            if (last && last[1] === t) last[1] = end
            else windows.push([t, end])
        }
    }
    return windows.map(([s, e]) => [toTime(s), toTime(e)])
}

/** Quanto dura o serviço (pelo nome, mesmo incompleto); sem nome conhecido, o passo da agenda. */
export function serviceMinutes(settings: AgendaSettings, service: string | null | undefined): number {
    const wanted = foldText(service || '')
    if (!wanted) return settings.services.length === 1 ? settings.services[0].minutes : settings.slot_minutes
    const exact = settings.services.find(s => foldText(s.name) === wanted)
    if (exact) return exact.minutes
    const similar = settings.services.filter(s => foldText(s.name).includes(wanted) || wanted.includes(foldText(s.name)))
    return similar.length ? Math.max(...similar.map(s => s.minutes)) : settings.slot_minutes
}

/** Nomes dos serviços escritos nas instruções (seções de serviços/atendimentos dos modelos). */
export function servicesFromInstructions(text: string | null | undefined): string[] {
    const names: string[] = []
    let inside = false
    for (const line of (text || '').split('\n')) {
        const item = line.match(/^\s*[-•*]\s+(.+)$/)
        if (!item) {
            inside = /^[^a-z]*(SERVIÇOS|ATENDIMENTOS)/.test(line.trim())
            continue
        }
        if (!inside) continue
        const name = item[1].split(/\s+[-–—]\s+|:|\bR\$/)[0].trim()
        if (name && !/^(não|se )/i.test(name) && !names.includes(name)) names.push(name)
    }
    return names.slice(0, 30)
}

/* ─── O que a IA recebe ─────────────────────────────────────────────────── */

const CONTEXT_DAYS = 14

export function agendaContext(o: { settings: AgendaSettings; appointments: Appointment[]; upcoming: Appointment[]; now: Date }): string {
    const { settings, appointments, upcoming, now } = o
    const today = wallClock(now).date
    const days: string[] = []
    for (let i = 0; i <= Math.min(CONTEXT_DAYS, settings.max_days_ahead); i++) {
        const date = addDays(today, i)
        const label = `${i === 0 ? 'hoje, ' : i === 1 ? 'amanhã, ' : ''}${dayLabel(date)} [${date}]`
        if (!settings.hours[String(weekdayOf(date))]) { days.push(`- ${label}: fechado`); continue }
        const windows = freeWindows(settings, appointments, date, now)
        days.push(`- ${label}: ${windows.length ? windows.map(([a, b]) => `${a} às ${b}`).join(' e ') : 'sem horário livre'}`)
    }
    const mine = upcoming.map(a => {
        const s = slotOf(a.starts_at)
        return `${slotLabel(s)}${a.service ? ` (${a.service})` : ''} [${s.date} ${s.time}]`
    })
    return [
        '[AGENDA] O sistema marca os horários de verdade. Isto VALE MAIS que qualquer instrução dizendo que você não vê a agenda ou que a equipe vai confirmar o horário.',
        settings.services.length
            ? `Serviços e quanto duram: ${settings.services.map(s => `${s.name} (${s.minutes} min)`).join('; ')}.`
            : `Cada atendimento dura ${settings.slot_minutes} minutos.`,
        `Períodos LIVRES (o serviço precisa caber inteiro no período; os horários começam de ${settings.slot_minutes} em ${settings.slot_minutes} minutos):`,
        ...days,
        settings.max_days_ahead > CONTEXT_DAYS ? `Para datas mais distantes (até ${settings.max_days_ahead} dias), pergunte o dia e a hora que ela quer: o sistema confere.` : '',
        mine.length ? `Horários que ESTA pessoa já tem: ${mine.join('; ')}.` : 'Esta pessoa ainda não tem horário marcado.',
        'COMO AGENDAR:',
        '- Horário de funcionamento NÃO quer dizer livre: antes de dizer que um horário dá, confira nos períodos livres daquele dia. Se não estiver lá, diga que não dá e ofereça outros.',
        '- Ofereça só horários dentro dos períodos livres, no máximo 3 opções por mensagem.',
        '- Marque quando ela escolher o dia e a hora e você souber o serviço e o nome dela. Aí confirme com alegria ("Prontinho, marquei!") e termine a mensagem com [AGENDAR: AAAA-MM-DD HH:MM | serviço | nome]. Sem esse marcador nada fica marcado: nunca diga que marcou sem ele.',
        '- Se ela só perguntou se tem horário, responda e pergunte se pode marcar (sem marcador).',
        '- Para trocar: [REMARCAR: AAAA-MM-DD HH:MM -> AAAA-MM-DD HH:MM]. Para desmarcar, só se ela pedir: [DESMARCAR: AAAA-MM-DD HH:MM].',
        '- Não repita o marcador de um horário que ela já tem. Para marcar, trocar ou desmarcar, não use [AVISAR_DONO] nem mande "Resumo do pedido".',
        '- Se ela quiser trocar ou desmarcar um horário que NÃO aparece na lista dos horários dela, não diga que fez: diga que vai confirmar com a equipe e termine com [AVISAR_DONO: PEDIDO DE HORÁRIO - o que ela quer].',
    ].filter(Boolean).join('\n')
}

/* ─── Marcadores da IA ──────────────────────────────────────────────────── */

export type AgendaAction =
    | { kind: 'agendar'; slot: Slot; service: string; name: string }
    | { kind: 'remarcar'; from: Slot; to: Slot }
    | { kind: 'desmarcar'; slot: Slot }

const MARKER = /\[\s*(AGENDAR|REMARCAR|DESMARCAR)\s*:\s*([^\]\n]*)\]/g

/** "2027-01-02 14:00", "02/01 14h30"... → dia e hora (data sem ano = a próxima). */
export function parseSlot(text: string, now: Date): Slot | null {
    const t = text.trim()
    const time = t.match(/(\d{1,2})\s*(?::|h)\s*(\d{2})?\s*$/i)
    if (!time) return null
    const hhmm = `${time[1].padStart(2, '0')}:${time[2] || '00'}`
    if (!TIME.test(hhmm)) return null
    const day = t.slice(0, time.index).trim()
    const iso = day.match(/^(\d{4})-(\d{2})-(\d{2})/)
    if (iso) return { date: `${iso[1]}-${iso[2]}-${iso[3]}`, time: hhmm }
    const br = day.match(/(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?/)
    if (!br) return null
    const today = wallClock(now).date
    const md = `${br[2].padStart(2, '0')}-${br[1].padStart(2, '0')}`
    let date = `${br[3] || today.slice(0, 4)}-${md}`
    if (!br[3] && date < today) date = `${Number(today.slice(0, 4)) + 1}-${md}`
    return { date, time: hhmm }
}

export function takeAgendaMarkers(reply: string, now: Date): { text: string; actions: AgendaAction[] } {
    const actions: AgendaAction[] = []
    for (const [, kind, body] of reply.matchAll(MARKER)) {
        if (kind === 'REMARCAR') {
            const [a, b] = body.split(/->|→|\bpara\b/)
            const from = a ? parseSlot(a, now) : null
            const to = b ? parseSlot(b, now) : null
            if (from && to) actions.push({ kind: 'remarcar', from, to })
            continue
        }
        const [when, service = '', name = ''] = body.split('|').map(s => s.trim())
        const slot = parseSlot(when, now)
        if (!slot) continue
        actions.push(kind === 'AGENDAR' ? { kind: 'agendar', slot, service, name } : { kind: 'desmarcar', slot })
    }
    const text = reply.replace(MARKER, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
    return { text, actions }
}

const CANCELLED = /\b(?:desmarquei|cancelei|desmarcad[oa]|cancelad[oa])\b/
const MOVED = /\b(?:remarquei|reagendei|remarcad[oa]|reagendad[oa]|(?:mudei|troquei|alterei|passei)\b.{0,40}\b(?:para|pra))\b/
const BOOKED = /\b(?:marquei|agendei|reservei|marcad[oa]|agendad[oa]|reservad[oa]|horario confirmado|consulta confirmada)\b/
const NOT_DONE = /\b(?:nao|ainda|se|quando|quer|posso|deseja|gostaria|caso|sem)\b/

/** Horas citadas na frase: "as 14h30" → "14:30" ("2 horas" não conta). */
const timesIn = (sentence: string) => [...sentence.matchAll(/\b([01]?\d|2[0-3])\s*(?:h|:)\s*([0-5]\d)?(?![a-z0-9])/g)]
    .map(m => `${m[1].padStart(2, '0')}:${m[2] || '00'}`)

/**
 * A IA disse que marcou, trocou ou desmarcou sem mandar marcador? Falar de um horário que ela já
 * tem é verdade; citar outro horário ou dizer que desmarcou, não. Perguntas não contam.
 */
export function claimsUnmarked(text: string | null | undefined, upcoming: Appointment[]): boolean {
    const mine = upcoming.map(a => slotOf(a.starts_at).time)
    return foldText(text || '').split(/(?<=[.!?])/).some(sentence => {
        if (/\?\s*$/.test(sentence.trim())) return false
        const said = (claim: RegExp) => {
            const m = sentence.match(claim)
            return !!m && !NOT_DONE.test(sentence.slice(0, m.index))
        }
        if (said(CANCELLED)) return true
        const moved = said(MOVED)
        if (!moved && !said(BOOKED)) return false
        if (!mine.length) return true
        const times = timesIn(sentence)
        if (!times.length) return false
        // Troca: vale o horário novo (o último citado).
        return moved ? !mine.includes(times[times.length - 1]) : !times.some(t => mine.includes(t))
    })
}

export const FALSE_BOOKING_INSTRUCTION = '⚠️ [CONFERÊNCIA] Você disse que marcou, trocou ou desmarcou um horário, mas não mandou o marcador, então NADA mudou na agenda. Se ela pediu e você sabe o que precisa, confirme de novo e termine com o marcador certo: [AGENDAR: AAAA-MM-DD HH:MM | serviço | nome], [REMARCAR: antigo -> novo] ou [DESMARCAR: AAAA-MM-DD HH:MM]. Se falta algo, pergunte, sem dizer que já fez. Se nada precisa mudar, responda sem dizer que fez.'
export const BOOKING_FALLBACK_QUESTION = 'Só para eu deixar certinho na agenda: me confirma o dia e o horário que você quer, e o seu nome? 😊'

function listSlots(slots: Slot[]): string {
    const sameDay = slots.every(s => s.date === slots[0].date)
    const parts = sameDay ? slots.map(s => timeLabel(s.time)) : slots.map(slotLabel)
    const joined = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} ou ${parts[parts.length - 1]}` : parts[0]
    return sameDay ? `${dayLabel(slots[0].date)} às ${joined}` : joined
}

/** Quando o horário pedido não dá: resposta pronta, só com horários realmente livres. */
export function bookingFailedReply(problem: SlotProblem, suggestions: Slot[]): string {
    if (problem === 'qual') return `Só para eu não mexer no horário errado: qual deles você quer mudar, ${listSlots(suggestions)}?`
    const lead = problem === 'ocupado' ? 'Ops, esse horário já está preenchido 😕'
        : problem === 'longe' ? 'Ainda não abri a agenda para essa data 😕'
            : 'Nesse horário não vou conseguir 😕'
    return suggestions.length
        ? `${lead} Tenho livre: ${listSlots(suggestions)}. Qual você prefere?`
        : `${lead} Me diz outro dia que eu vejo aqui para você.`
}

/* ─── Avisos para o dono ────────────────────────────────────────────────── */

/** Para o dono, quando não deu para gravar: o que a IA ia fazer. */
export function actionDetails(action: AgendaAction): string {
    if (action.kind === 'remarcar') return `trocar ${slotLabel(action.from)} para ${slotLabel(action.to)}`
    if (action.kind === 'desmarcar') return `desmarcar ${slotLabel(action.slot)}`
    return [`marcar ${slotLabel(action.slot)}`, action.service, action.name].filter(Boolean).join(' - ')
}

export interface AgendaChange {
    kind: 'novo' | 'remarcado' | 'desmarcado'
    slot: Slot
    from?: Slot
    service: string | null
    name: string | null
}

export const CHANGE_TITLES: Record<AgendaChange['kind'], string> = {
    novo: '📅 Novo horário marcado',
    remarcado: '🔁 Horário remarcado',
    desmarcado: '❌ Horário desmarcado',
}

export function changeDetails(change: AgendaChange): string {
    return [slotLabel(change.slot), change.service].filter(Boolean).join(' — ')
}

export function agendaAlertText(change: AgendaChange, o: { phone: string; chatUrl: string | null }): string {
    return [
        `*${CHANGE_TITLES[change.kind]}*`,
        '',
        `👤 *Cliente:* ${change.name?.trim() || 'Não informado'}`,
        `📱 *WhatsApp:* ${o.phone}`,
        change.service ? `📝 *Serviço:* ${change.service}` : null,
        change.from ? `⏮️ *Era:* ${slotLabel(change.from)}` : null,
        `🗓️ *${change.kind === 'desmarcado' ? 'Era' : 'Quando'}:* ${slotLabel(change.slot)}`,
        o.chatUrl ? `🔗 ${o.chatUrl}` : null,
        '',
        'A IA cuidou pela conversa. Veja todos os horários na tela Agenda do CRM.',
    ].filter((l): l is string => l !== null).join('\n')
}
