'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { CalendarDays, Loader2, MessageSquare, Plus, Ban, Trash2 } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAccount } from '@/components/team/AccountProvider'
import { cn } from '@/lib/utils'
import { PageShell, PageHeader, EmptyState, cardClass, buttonClass } from '@/components/ui/page'
import {
    addDays, atWall, dayLabel, normalizeSettings, servicesFromInstructions, slotOf, slotProblem, timeLabel, wallClock,
    DEFAULT_SETTINGS, type AgendaSettings, type Appointment,
} from '@/services/agenda/agenda'

const inputClass = 'bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 text-sm'
const labelClass = 'block text-[13px] font-medium text-slate-700 mb-1.5'
const WEEK = [['1', 'Segunda'], ['2', 'Terça'], ['3', 'Quarta'], ['4', 'Quinta'], ['5', 'Sexta'], ['6', 'Sábado'], ['0', 'Domingo']]
const NOTICE = [[0, 'Sem antecedência'], [30, '30 minutos antes'], [60, '1 hora antes'], [120, '2 horas antes'], [240, '4 horas antes'], [1440, '1 dia antes']] as const

type Row = Appointment & { source?: string }
type Draft = { kind: 'marcar' | 'bloquear'; date: string; time: string; until: string; minutes: number; name: string; phone: string; service: string }

const emptyDraft = (kind: Draft['kind']): Draft => ({ kind, date: wallClock(new Date()).date, time: '09:00', until: '18:00', minutes: 30, name: '', phone: '', service: '' })

export default function AgendaPage() {
    const [loading, setLoading] = useState(true)
    const [unavailable, setUnavailable] = useState(false)
    // Atendente usa a agenda da conta do dono (sem mexer na configuração)
    const { accountId: userId, isMember } = useAccount()
    const [settings, setSettings] = useState<AgendaSettings>(DEFAULT_SETTINGS)
    const [rows, setRows] = useState<Row[]>([])
    const [tab, setTab] = useState<'horarios' | 'configurar'>('horarios')
    const [showPast, setShowPast] = useState(false)
    const [draft, setDraft] = useState<Draft | null>(null)
    const [saving, setSaving] = useState(false)

    const loadRows = async (uid: string) => {
        const { data, error } = await supabase.from('appointments')
            .select('id, starts_at, ends_at, status, contact_id, customer_name, phone, service, source')
            .eq('user_id', uid).neq('status', 'cancelado')
            .gte('starts_at', new Date(Date.now() - 30 * 86_400_000).toISOString())
            .order('starts_at').limit(1000)
        if (error) throw error
        setRows((data || []) as Row[])
    }

    useEffect(() => {
        void (async () => {
            try {
                const { data, error } = await supabase.from('agenda_settings').select('*').eq('user_id', userId).maybeSingle()
                if (error) throw error
                if (data) setSettings(normalizeSettings(data))
                else if (!isMember) setTab('configurar')
                await loadRows(userId)
            } catch (e) {
                console.error('Erro ao carregar a agenda:', e)
                setUnavailable(true)
            }
            setLoading(false)
        })()
    }, [])

    const save = async (next: AgendaSettings, message: string) => {
        if (next.enabled && !Object.keys(normalizeSettings({ ...next }).hours).length) {
            toast.error('Marque pelo menos um dia de atendimento antes de ligar.')
            return
        }
        setSaving(true)
        const clean = normalizeSettings({ ...next })
        const { error } = await supabase.from('agenda_settings').upsert({ user_id: userId, ...clean, updated_at: new Date().toISOString() })
        setSaving(false)
        if (error) { console.error(error); toast.error('Não consegui salvar. Tente de novo.'); return }
        setSettings(clean)
        toast.success(message)
    }

    const importServices = async () => {
        const { data } = await supabase.from('ai_configurations').select('system_prompt').eq('user_id', userId)
        const found = (data || []).flatMap(c => servicesFromInstructions(c.system_prompt))
        const known = settings.services.map(s => s.name.toLowerCase())
        const add = [...new Set(found)].filter(n => !known.includes(n.toLowerCase()))
        if (!add.length) { toast.info('Não achei serviços novos nas instruções.'); return }
        setSettings({ ...settings, services: [...settings.services, ...add.map(name => ({ name, minutes: 30 }))] })
        toast.success(`${add.length} serviço(s) trazido(s). Confira quanto dura cada um e salve.`)
    }

    const setDay = (day: string, ranges: [string, string][]) => {
        const hours = { ...settings.hours }
        if (ranges.length) hours[day] = ranges
        else delete hours[day]
        setSettings({ ...settings, hours })
    }

    const addRow = async () => {
        if (!draft) return
        const start = atWall(draft.date, draft.time)
        const end = draft.kind === 'bloquear' ? atWall(draft.date, draft.until) : new Date(start.getTime() + draft.minutes * 60_000)
        if (!(end > start)) { toast.error('Confira os horários.'); return }
        if (draft.kind === 'marcar') {
            if (!draft.name.trim()) { toast.error('Escreva o nome.'); return }
            const problem = slotProblem({ ...settings, min_notice_minutes: 0, max_days_ahead: 3650 }, rows, { date: draft.date, time: draft.time }, draft.minutes, new Date())
            if (problem === 'ocupado' && !window.confirm('Já tem alguém ou um bloqueio nesse horário. Marcar mesmo assim?')) return
            if (problem === 'fechado' && !window.confirm('Esse horário fica fora do seu atendimento. Marcar mesmo assim?')) return
        }
        setSaving(true)
        const { error } = await supabase.from('appointments').insert({
            user_id: userId,
            customer_name: draft.kind === 'marcar' ? draft.name.trim() : null,
            phone: draft.phone.replace(/\D/g, '') || null,
            service: draft.service.trim() || null,
            starts_at: start.toISOString(),
            ends_at: end.toISOString(),
            status: draft.kind === 'bloquear' ? 'bloqueado' : 'marcado',
            source: 'manual',
        })
        setSaving(false)
        if (error) { console.error(error); toast.error('Não consegui salvar.'); return }
        toast.success(draft.kind === 'bloquear' ? 'Horário bloqueado.' : 'Horário marcado.')
        setDraft(null)
        await loadRows(userId)
    }

    const setStatus = async (row: Row, status: 'concluido' | 'faltou' | 'cancelado') => {
        if (status === 'cancelado') {
            const text = row.status === 'bloqueado' ? 'Liberar esse horário?' : 'Desmarcar? A pessoa não é avisada sozinha: avise pela conversa.'
            if (!window.confirm(text)) return
        }
        const { error } = await supabase.from('appointments').update({ status, updated_at: new Date().toISOString() }).eq('id', row.id)
        if (error) { toast.error('Não consegui mudar.'); return }
        await loadRows(userId)
    }

    const today = wallClock(new Date()).date
    const visible = rows.filter(r => (showPast ? slotOf(r.starts_at).date < today : slotOf(r.starts_at).date >= today))
    const days = [...new Set(visible.map(r => slotOf(r.starts_at).date))]
    if (showPast) days.reverse()
    const dayTitle = (date: string) => date === today ? `Hoje, ${dayLabel(date)}` : date === addDays(today, 1) ? `Amanhã, ${dayLabel(date)}` : dayLabel(date)

    if (loading) {
        return <PageShell><div className="h-40 flex items-center justify-center"><Loader2 className="w-6 h-6 text-emerald-600 animate-spin" /></div></PageShell>
    }

    return (
        <PageShell className="max-w-3xl">
            <PageHeader
                title="Agenda"
                description={isMember ? 'Os horários da loja. Você pode marcar, desmarcar e bloquear.' : 'Com a opção ligada, a IA marca, remarca e desmarca pelo WhatsApp, só nos horários livres.'}
            />

            {unavailable ? (
                <EmptyState icon={<CalendarDays className="w-5 h-5" />} title="A agenda ainda não está disponível">Tente de novo daqui a pouco.</EmptyState>
            ) : (
                <>
                    {!isMember && (
                        <>
                            <div className={cn(cardClass, 'p-4 flex items-center justify-between gap-4')}>
                                <div>
                                    <p className="font-semibold text-slate-900">A IA marca horários sozinha</p>
                                    <p className="text-sm text-slate-500">{settings.enabled ? 'Ligada: a IA oferece só o que está livre.' : 'Desligada: a IA não marca nada.'}</p>
                                </div>
                                <button type="button" role="switch" aria-checked={settings.enabled} disabled={saving}
                                    onClick={() => save({ ...settings, enabled: !settings.enabled }, settings.enabled ? 'A IA não marca mais sozinha.' : 'Pronto! A IA já pode marcar.')}
                                    className={cn('relative w-12 h-7 rounded-full shrink-0 transition', settings.enabled ? 'bg-emerald-600' : 'bg-slate-300')}>
                                    <span className={cn('absolute top-1 w-5 h-5 rounded-full bg-white shadow transition-all', settings.enabled ? 'left-6' : 'left-1')} />
                                </button>
                            </div>

                            <div className="flex gap-1 bg-slate-100 rounded-lg p-1 w-fit">
                                {([['horarios', 'Horários'], ['configurar', 'Configurar']] as const).map(([id, label]) => (
                                    <button key={id} type="button" onClick={() => setTab(id)}
                                        className={cn('px-4 py-1.5 rounded-md text-sm font-medium', tab === id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500')}>{label}</button>
                                ))}
                            </div>
                        </>
                    )}

                    {tab === 'horarios' ? (
                        <>
                            <div className="flex flex-wrap gap-2">
                                <button type="button" className={buttonClass.primary} onClick={() => setDraft(emptyDraft('marcar'))}><Plus className="w-4 h-4" /> Marcar horário</button>
                                <button type="button" className={buttonClass.secondary} onClick={() => setDraft(emptyDraft('bloquear'))}><Ban className="w-4 h-4" /> Bloquear (folga)</button>
                                <button type="button" className="text-sm text-emerald-700 hover:underline ml-auto" onClick={() => setShowPast(!showPast)}>{showPast ? 'Ver próximos' : 'Ver anteriores'}</button>
                            </div>

                            {draft && (
                                <div className={cn(cardClass, 'p-4 space-y-3')}>
                                    <p className="font-semibold text-slate-900">{draft.kind === 'marcar' ? 'Marcar horário' : 'Bloquear horário'}</p>
                                    <div className="grid grid-cols-2 gap-3">
                                        <label className="col-span-2 sm:col-span-1"><span className={labelClass}>Dia</span>
                                            <input type="date" className={cn(inputClass, 'w-full')} value={draft.date} onChange={e => setDraft({ ...draft, date: e.target.value })} /></label>
                                        <label><span className={labelClass}>{draft.kind === 'marcar' ? 'Hora' : 'Das'}</span>
                                            <input type="time" className={cn(inputClass, 'w-full')} value={draft.time} onChange={e => setDraft({ ...draft, time: e.target.value })} /></label>
                                        {draft.kind === 'bloquear' ? (
                                            <label><span className={labelClass}>Até</span>
                                                <input type="time" className={cn(inputClass, 'w-full')} value={draft.until} onChange={e => setDraft({ ...draft, until: e.target.value })} /></label>
                                        ) : (
                                            <label><span className={labelClass}>Dura (minutos)</span>
                                                <input type="number" min={5} step={5} className={cn(inputClass, 'w-full')} value={draft.minutes} onChange={e => setDraft({ ...draft, minutes: Number(e.target.value) })} /></label>
                                        )}
                                        {draft.kind === 'marcar' && (
                                            <>
                                                <label className="col-span-2 sm:col-span-1"><span className={labelClass}>Nome</span>
                                                    <input className={cn(inputClass, 'w-full')} value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} /></label>
                                                <label><span className={labelClass}>WhatsApp (opcional)</span>
                                                    <input inputMode="tel" className={cn(inputClass, 'w-full')} value={draft.phone} onChange={e => setDraft({ ...draft, phone: e.target.value })} /></label>
                                            </>
                                        )}
                                        <label className="col-span-2"><span className={labelClass}>{draft.kind === 'marcar' ? 'Serviço' : 'Motivo (opcional)'}</span>
                                            <input list="servicos" className={cn(inputClass, 'w-full')} value={draft.service}
                                                onChange={e => {
                                                    const found = settings.services.find(s => s.name === e.target.value)
                                                    setDraft({ ...draft, service: e.target.value, minutes: found?.minutes ?? draft.minutes })
                                                }} /></label>
                                        <datalist id="servicos">{settings.services.map(s => <option key={s.name} value={s.name} />)}</datalist>
                                    </div>
                                    <div className="flex gap-2">
                                        <button type="button" className={buttonClass.primary} disabled={saving} onClick={addRow}>Salvar</button>
                                        <button type="button" className={buttonClass.secondary} onClick={() => setDraft(null)}>Cancelar</button>
                                    </div>
                                </div>
                            )}

                            {!days.length ? (
                                <EmptyState icon={<CalendarDays className="w-5 h-5" />} title={showPast ? 'Nada nos últimos 30 dias' : 'Nenhum horário marcado ainda'}>
                                    {isMember ? 'Os horários marcados aparecem aqui.' : settings.enabled ? 'Quando alguém marcar pelo WhatsApp, aparece aqui.' : 'Configure os horários e ligue a opção acima.'}
                                </EmptyState>
                            ) : days.map(date => (
                                <div key={date} className={cn(cardClass, 'p-4')}>
                                    <p className="font-semibold text-slate-900 first-letter:uppercase">{dayTitle(date)}</p>
                                    <div className="divide-y divide-slate-100">
                                        {visible.filter(r => slotOf(r.starts_at).date === date).map(r => (
                                            <div key={r.id} className="py-3 flex flex-wrap items-center gap-x-3 gap-y-2">
                                                <p className="w-28 text-sm font-semibold text-slate-900 tabular-nums">{timeLabel(slotOf(r.starts_at).time)} – {timeLabel(slotOf(r.ends_at).time)}</p>
                                                <div className="flex-1 min-w-[10rem]">
                                                    <p className="text-sm text-slate-900">
                                                        {r.status === 'bloqueado' ? 'Bloqueado' : r.customer_name || 'Sem nome'}
                                                        {r.source === 'ia' && <span className="ml-2 text-[11px] font-medium text-emerald-700 bg-emerald-50 rounded px-1.5 py-0.5">pela IA</span>}
                                                        {r.status === 'concluido' && <span className="ml-2 text-[11px] text-slate-500">compareceu</span>}
                                                        {r.status === 'faltou' && <span className="ml-2 text-[11px] text-rose-600">faltou</span>}
                                                    </p>
                                                    {r.service && <p className="text-xs text-slate-500">{r.service}</p>}
                                                </div>
                                                <div className="flex gap-3 text-xs font-medium">
                                                    {r.contact_id && <Link href={`/dashboard/chat?contactId=${r.contact_id}`} className="inline-flex items-center gap-1 text-slate-600 hover:underline"><MessageSquare className="w-3.5 h-3.5" /> Conversa</Link>}
                                                    {r.status === 'marcado' && <button type="button" className="text-emerald-700 hover:underline" onClick={() => setStatus(r, 'concluido')}>Compareceu</button>}
                                                    {r.status === 'marcado' && slotOf(r.starts_at).date <= today && <button type="button" className="text-amber-700 hover:underline" onClick={() => setStatus(r, 'faltou')}>Faltou</button>}
                                                    {(r.status === 'marcado' || r.status === 'bloqueado') && <button type="button" className="text-rose-600 hover:underline" onClick={() => setStatus(r, 'cancelado')}>{r.status === 'bloqueado' ? 'Liberar' : 'Desmarcar'}</button>}
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            ))}
                        </>
                    ) : (
                        <div className={cn(cardClass, 'p-4 sm:p-5 space-y-5')}>
                            <div>
                                <p className="font-semibold text-slate-900 mb-2">Dias e horários</p>
                                <div className="space-y-2">
                                    {WEEK.map(([day, label]) => {
                                        const ranges = settings.hours[day] || []
                                        return (
                                            <div key={day} className="flex flex-wrap items-center gap-2">
                                                <label className="w-24 flex items-center gap-2 text-sm text-slate-700">
                                                    <input type="checkbox" checked={!!ranges.length} onChange={e => setDay(day, e.target.checked ? [['09:00', '18:00']] : [])} className="accent-emerald-600" />
                                                    {label}
                                                </label>
                                                {ranges.map(([from, to], i) => (
                                                    <span key={i} className="flex items-center gap-1">
                                                        <input type="time" aria-label={`${label}: abre`} value={from} className={cn(inputClass, 'px-2 py-1')} onChange={e => setDay(day, ranges.map((r, j) => j === i ? [e.target.value, r[1]] : r))} />
                                                        <span className="text-slate-400 text-xs">às</span>
                                                        <input type="time" aria-label={`${label}: fecha`} value={to} className={cn(inputClass, 'px-2 py-1')} onChange={e => setDay(day, ranges.map((r, j) => j === i ? [r[0], e.target.value] : r))} />
                                                        {i > 0 && <button type="button" aria-label="Tirar intervalo" onClick={() => setDay(day, ranges.filter((_, j) => j !== i))} className="text-slate-400 hover:text-rose-600"><Trash2 className="w-3.5 h-3.5" /></button>}
                                                    </span>
                                                ))}
                                                {ranges.length === 1 && (
                                                    <button type="button" className="text-xs text-emerald-700 hover:underline" onClick={() => setDay(day, [[ranges[0][0], '12:00'], ['13:00', ranges[0][1]]])}>+ pausa de almoço</button>
                                                )}
                                            </div>
                                        )
                                    })}
                                </div>
                            </div>

                            <div>
                                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                                    <p className="font-semibold text-slate-900">Serviços e quanto duram</p>
                                    <button type="button" className="text-xs text-emerald-700 hover:underline" onClick={importServices}>Trazer das instruções da IA</button>
                                </div>
                                <div className="space-y-2">
                                    {settings.services.map((s, i) => (
                                        <div key={i} className="flex gap-2 items-center">
                                            <input aria-label="Nome do serviço" className={cn(inputClass, 'flex-1 min-w-0')} placeholder="Ex.: Corte feminino" value={s.name}
                                                onChange={e => setSettings({ ...settings, services: settings.services.map((x, j) => j === i ? { ...x, name: e.target.value } : x) })} />
                                            <input aria-label="Minutos" type="number" min={5} step={5} className={cn(inputClass, 'w-20')} value={s.minutes}
                                                onChange={e => setSettings({ ...settings, services: settings.services.map((x, j) => j === i ? { ...x, minutes: Number(e.target.value) } : x) })} />
                                            <span className="text-xs text-slate-500">min</span>
                                            <button type="button" aria-label="Tirar serviço" onClick={() => setSettings({ ...settings, services: settings.services.filter((_, j) => j !== i) })} className="text-slate-400 hover:text-rose-600"><Trash2 className="w-4 h-4" /></button>
                                        </div>
                                    ))}
                                    <button type="button" className="text-sm text-emerald-700 hover:underline" onClick={() => setSettings({ ...settings, services: [...settings.services, { name: '', minutes: 30 }] })}>+ Serviço</button>
                                </div>
                            </div>

                            <div className="grid sm:grid-cols-2 gap-3">
                                <label><span className={labelClass}>Os horários começam de</span>
                                    <select className={cn(inputClass, 'w-full')} value={settings.slot_minutes} onChange={e => setSettings({ ...settings, slot_minutes: Number(e.target.value) })}>
                                        {[15, 20, 30, 45, 60].map(n => <option key={n} value={n}>{n} em {n} minutos</option>)}
                                    </select></label>
                                <label><span className={labelClass}>Quantas pessoas você atende ao mesmo tempo?</span>
                                    <input type="number" min={1} max={50} className={cn(inputClass, 'w-full')} value={settings.capacity} onChange={e => setSettings({ ...settings, capacity: Number(e.target.value) })} /></label>
                                <label><span className={labelClass}>Pode marcar até quando?</span>
                                    <select className={cn(inputClass, 'w-full')} value={settings.min_notice_minutes} onChange={e => setSettings({ ...settings, min_notice_minutes: Number(e.target.value) })}>
                                        {NOTICE.map(([n, label]) => <option key={n} value={n}>{label}</option>)}
                                    </select></label>
                                <label><span className={labelClass}>Agenda aberta para os próximos</span>
                                    <select className={cn(inputClass, 'w-full')} value={settings.max_days_ahead} onChange={e => setSettings({ ...settings, max_days_ahead: Number(e.target.value) })}>
                                        {[7, 15, 30, 60, 90].map(n => <option key={n} value={n}>{n} dias</option>)}
                                    </select></label>
                            </div>

                            <button type="button" className={cn(buttonClass.primary, 'w-full h-10')} disabled={saving} onClick={() => save(settings, 'Agenda salva.')}>
                                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : null} Salvar
                            </button>
                        </div>
                    )}
                </>
            )}
        </PageShell>
    )
}
