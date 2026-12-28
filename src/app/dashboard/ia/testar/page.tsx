'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { FlaskConical, GraduationCap, Loader2, RefreshCw, RotateCcw, Send } from 'lucide-react'
import { toast } from 'sonner'
import { supabase } from '@/lib/supabase'
import { cn } from '@/lib/utils'
import { PageShell, PageHeader, cardClass, buttonClass } from '@/components/ui/page'
import { addExample } from '@/services/whatsapp/teach'
import { templateById } from '@/services/templates/business-templates'
import type { SimMessage, SimNote, SimReply } from '@/services/whatsapp/simulator'
import type { TeachTarget } from '@/services/whatsapp/simulator-scenario'

type ApiReply = SimReply & {
    state: { orderRegistered: boolean; campaignId: string | null }
    teach: TeachTarget | null
    campaignName: string | null
}
interface Turn { customer: string; reply?: ApiReply }
interface Number_ { id: string; display_name: string | null; instance_name: string }
interface Campaign { id: string; name: string; instance_id: string | null; is_active: boolean }

const SUGGESTIONS = ['Oi, quero saber mais', 'Quanto custa?', 'Vocês entregam na minha cidade?', 'Quero comprar', 'Tem desconto?']

const NOTE_STYLE: Record<SimNote['tone'], string> = {
    info: 'bg-slate-100 text-slate-600',
    aviso: 'bg-amber-50 text-amber-800 ring-1 ring-amber-200',
    venda: 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200',
}

/** *negrito* do WhatsApp aparece em negrito. */
function Formatted({ text }: { text: string }) {
    return (
        <>
            {text.split(/(\*[^*\n]+\*)/).map((part, i) =>
                /^\*[^*\n]+\*$/.test(part) ? <strong key={i}>{part.slice(1, -1)}</strong> : <span key={i}>{part}</span>
            )}
        </>
    )
}

export default function TestarIaPage() {
    const [numbers, setNumbers] = useState<Number_[]>([])
    const [campaigns, setCampaigns] = useState<Campaign[]>([])
    const [instanceId, setInstanceId] = useState('')
    const [campaign, setCampaign] = useState('auto')
    const [suggestions, setSuggestions] = useState(SUGGESTIONS)
    const [bookingTip, setBookingTip] = useState(false)
    const [loading, setLoading] = useState(true)
    const [turns, setTurns] = useState<Turn[]>([])
    const [input, setInput] = useState('')
    const [sending, setSending] = useState(false)
    const [teaching, setTeaching] = useState<number | null>(null)
    const [answer, setAnswer] = useState('')
    const [saving, setSaving] = useState(false)
    const run = useRef(0)
    const chatRef = useRef<HTMLDivElement>(null)
    const teachRef = useRef<HTMLDivElement>(null)

    useEffect(() => {
        void (async () => {
            const { data: { user } } = await supabase.auth.getUser()
            if (!user) return
            const [nums, camps] = await Promise.all([
                supabase.from('whatsapp_instances').select('id, display_name, instance_name').eq('user_id', user.id).neq('provider_type', 'INSTAGRAM').order('created_at'),
                supabase.from('campaigns').select('id, name, instance_id, is_active').eq('user_id', user.id).order('created_at'),
            ])
            const list = (nums.data as Number_[]) || []
            const all = (camps.data as Campaign[]) || []
            setNumbers(list)
            setCampaigns(all)
            // Vindo de "Modelos prontos": o número escolhido lá e as perguntas do tipo de negócio.
            const params = new URLSearchParams(window.location.search)
            setSuggestions(templateById(params.get('modelo'))?.tests ?? SUGGESTIONS)
            setBookingTip(['salao', 'clinica'].includes(params.get('modelo') || ''))
            const asked = list.find(n => n.id === params.get('numero'))
            // Começa no número que tem campanha ligada (é onde a IA trabalha).
            setInstanceId((asked || list.find(n => all.some(c => c.instance_id === n.id && c.is_active)) || list[0])?.id || '')
            setLoading(false)
        })()
    }, [])

    useEffect(() => {
        const el = chatRef.current
        if (el) el.scrollTop = el.scrollHeight
    }, [turns, sending])

    // A caixa do "Responda assim" fica inteira na tela, na mensagem em que foi aberta.
    useEffect(() => {
        teachRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    }, [teaching])

    const reset = useCallback(() => {
        run.current += 1
        setTurns([])
        setTeaching(null)
        setSending(false)
    }, [])

    async function send(text: string, base: Turn[] = turns) {
        const message = text.trim()
        if (!message || sending) return
        const thisRun = ++run.current
        setSending(true)
        setTeaching(null)
        setInput('')
        setTurns([...base, { customer: message }])
        const history: SimMessage[] = base.flatMap(t => [
            { from: 'cliente' as const, text: t.customer },
            ...(t.reply?.history ?? []).map(h => ({ from: 'ia' as const, text: h })),
        ])
        const state = [...base].reverse().find(t => t.reply)?.reply?.state
        try {
            const res = await fetch('/api/ia/testar', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ instanceId, campaign, history, message, state }),
            })
            const data = await res.json().catch(() => ({}))
            if (!res.ok) throw new Error(data.error || 'Não consegui testar agora.')
            if (run.current === thisRun) setTurns([...base, { customer: message, reply: data as ApiReply }])
        } catch (err) {
            if (run.current !== thisRun) return
            toast.error(err instanceof Error ? err.message : 'Não consegui testar agora.')
            setTurns(base)
            setInput(message)
        } finally {
            if (run.current === thisRun) setSending(false)
        }
    }

    function openTeach(i: number) {
        setTeaching(i)
        setAnswer(turns[i].reply?.bubbles.join('\n') || '')
    }

    async function saveTeach(i: number) {
        const turn = turns[i]
        const target = turn.reply?.teach
        if (!target || !answer.trim()) return
        setSaving(true)
        try {
            const { data: { user } } = await supabase.auth.getUser()
            if (!user) throw new Error('sem login')
            const { data: row, error: readErr } = await supabase.from(target.table).select('system_prompt')
                .eq('id', target.id).eq('user_id', user.id).single()
            if (readErr) throw readErr
            const { data, error } = await supabase.from(target.table)
                .update({ system_prompt: addExample(row.system_prompt, turn.customer, answer), updated_at: new Date().toISOString() })
                .eq('id', target.id).eq('user_id', user.id).select('id')
            if (error) throw error
            if (!data?.length) throw new Error('nada gravado')
            setTeaching(null)
            toast.success('Pronto! A IA já aprendeu. Toque em "Testar de novo" para conferir.')
        } catch {
            toast.error('Não consegui salvar. Tente de novo.')
        } finally {
            setSaving(false)
        }
    }

    const shownCampaigns = campaigns.filter(c => !instanceId || c.instance_id === instanceId)
    const paused = !!turns[turns.length - 1]?.reply?.paused
    const selectClass = 'h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 max-w-full'

    return (
        <PageShell className="max-w-3xl">
            <PageHeader
                title="Testar minha IA"
                description="Escreva como se você fosse um cliente e veja o que ela responde. Nada é enviado no WhatsApp e nenhum pedido é criado."
                actions={
                    <button type="button" className={buttonClass.secondary} onClick={reset} disabled={!turns.length}>
                        <RotateCcw className="w-4 h-4" /> Começar de novo
                    </button>
                }
            />

            {bookingTip && (
                <p className="text-sm text-slate-600 bg-emerald-50 border border-emerald-100 rounded-lg px-3 py-2">
                    Quer que a IA marque o horário sozinha? <Link href="/dashboard/agenda" className="font-medium text-emerald-700 hover:underline">Configure a Agenda</Link> e ligue.
                </p>
            )}

            {loading ? (
                <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-slate-400" /></div>
            ) : (
                <div className={cn(cardClass, 'overflow-hidden')}>
                    {(numbers.length > 1 || shownCampaigns.length > 0) && (
                        <div className="flex flex-wrap gap-2 p-3 border-b border-slate-100">
                            {numbers.length > 1 && (
                                <select className={selectClass} value={instanceId} aria-label="Número"
                                    onChange={e => { setInstanceId(e.target.value); setCampaign('auto'); reset() }}>
                                    {numbers.map(n => <option key={n.id} value={n.id}>Número: {n.display_name || n.instance_name}</option>)}
                                </select>
                            )}
                            {shownCampaigns.length > 0 && (
                                <select className={selectClass} value={campaign} aria-label="Produto"
                                    onChange={e => { setCampaign(e.target.value); reset() }}>
                                    <option value="auto">Produto: a IA descobre (como no WhatsApp)</option>
                                    {shownCampaigns.map(c => (
                                        <option key={c.id} value={c.id}>Produto: {c.name}{c.is_active ? '' : ' (pausada)'}</option>
                                    ))}
                                </select>
                            )}
                        </div>
                    )}

                    <div ref={chatRef} className="h-[58vh] min-h-[380px] overflow-y-auto bg-slate-50 p-3 sm:p-4 space-y-3">
                        {!turns.length && (
                            <div className="h-full flex flex-col items-center justify-center text-center px-4">
                                <div className="w-12 h-12 mb-3 rounded-xl bg-white ring-1 ring-slate-200 flex items-center justify-center text-emerald-600">
                                    <FlaskConical className="w-6 h-6" />
                                </div>
                                <p className="font-medium text-slate-900">Mande a primeira mensagem, como um cliente faria</p>
                                <div className="flex flex-wrap justify-center gap-2 mt-4">
                                    {suggestions.map(s => (
                                        <button key={s} type="button" onClick={() => send(s)}
                                            className="h-8 px-3 rounded-full text-sm bg-white ring-1 ring-slate-200 text-slate-600 hover:bg-emerald-50 hover:ring-emerald-200">
                                            {s}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}

                        {turns.map((t, i) => (
                            <div key={i} className="space-y-2">
                                <div className="flex justify-end">
                                    <p className="max-w-[85%] rounded-2xl rounded-br-sm bg-emerald-600 text-white px-3.5 py-2 text-sm whitespace-pre-wrap break-words">{t.customer}</p>
                                </div>
                                {t.reply?.bubbles.map((b, j) => (
                                    <div key={j} className="flex">
                                        <p className="max-w-[85%] rounded-2xl rounded-bl-sm bg-white ring-1 ring-slate-200 text-slate-800 px-3.5 py-2 text-sm whitespace-pre-wrap break-words">
                                            <Formatted text={b} />
                                        </p>
                                    </div>
                                ))}
                                {t.reply?.media && (
                                    <a href={t.reply.media.url} target="_blank" rel="noreferrer" className="inline-block max-w-[60%]">
                                        {t.reply.media.type === 'image'
                                            // eslint-disable-next-line @next/next/no-img-element
                                            ? <img src={t.reply.media.url} alt={t.reply.media.name} className="max-h-48 rounded-xl ring-1 ring-slate-200" />
                                            : <span className="text-sm text-emerald-700 underline">📎 {t.reply.media.name}</span>}
                                    </a>
                                )}
                                {t.reply?.notes.map((n, j) => (
                                    <p key={j} className={cn('w-fit max-w-full rounded-lg px-2.5 py-1 text-xs', NOTE_STYLE[n.tone])}>{n.text}</p>
                                ))}
                                {t.reply && t.reply.bubbles.length > 0 && (
                                    teaching === i ? (
                                        <div ref={teachRef} className="rounded-xl bg-white ring-1 ring-emerald-200 p-3 space-y-2">
                                            <p className="text-sm font-medium text-slate-900">Como você quer que ela responda quando falarem isso?</p>
                                            <textarea value={answer} onChange={e => setAnswer(e.target.value)} rows={4} maxLength={600}
                                                className="w-full rounded-lg border border-slate-200 p-2.5 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500" />
                                            <p className="text-xs text-slate-500">
                                                Fica guardado em: {t.reply.teach?.name}. Dá para voltar atrás em{' '}
                                                <Link href="/dashboard/ia/historico" className="text-emerald-700 underline">Histórico das regras</Link>.
                                            </p>
                                            <div className="flex gap-2">
                                                <button type="button" className={buttonClass.primary} disabled={saving || !answer.trim()} onClick={() => saveTeach(i)}>
                                                    {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <GraduationCap className="w-4 h-4" />} Ensinar a IA
                                                </button>
                                                <button type="button" className={buttonClass.secondary} disabled={saving} onClick={() => setTeaching(null)}>Cancelar</button>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="flex flex-wrap gap-3">
                                            {t.reply.teach && (
                                                <button type="button" onClick={() => openTeach(i)} className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 hover:underline">
                                                    <GraduationCap className="w-3.5 h-3.5" /> Responda assim
                                                </button>
                                            )}
                                            {i === turns.length - 1 && !sending && (
                                                <button type="button" onClick={() => send(t.customer, turns.slice(0, i))} className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:underline">
                                                    <RefreshCw className="w-3.5 h-3.5" /> Testar de novo
                                                </button>
                                            )}
                                        </div>
                                    )
                                )}
                            </div>
                        ))}

                        {sending && (
                            <div className="flex">
                                <p className="rounded-2xl rounded-bl-sm bg-white ring-1 ring-slate-200 text-slate-400 px-3.5 py-2 text-sm flex items-center gap-2">
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> digitando…
                                </p>
                            </div>
                        )}
                        {paused && (
                            <p className="text-center text-xs text-amber-700 bg-amber-50 ring-1 ring-amber-200 rounded-lg py-2 px-3">
                                Aqui a IA pararia e você assumiria a conversa. Toque em “Começar de novo” para testar outra.
                            </p>
                        )}
                    </div>

                    <form className="flex gap-2 p-3 border-t border-slate-100" onSubmit={e => { e.preventDefault(); void send(input) }}>
                        <input value={input} onChange={e => setInput(e.target.value)} maxLength={1500} disabled={paused}
                            placeholder="Escreva como um cliente…"
                            className="flex-1 min-w-0 h-10 rounded-lg border border-slate-200 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:bg-slate-50" />
                        <button type="submit" className={cn(buttonClass.primary, 'h-10')} disabled={sending || paused || !input.trim()} aria-label="Enviar">
                            <Send className="w-4 h-4" />
                        </button>
                    </form>
                </div>
            )}

            <p className="text-xs text-slate-400">
                Cada resposta do teste usa a IA da sua conta, como uma resposta de verdade. Funis automáticos e follow-up não rodam aqui.
            </p>
        </PageShell>
    )
}
