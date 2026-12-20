'use client'
import { useState } from 'react'
import { Plus, Trash2, Send, Layout, MessageSquare, Info, AlertCircle, CheckCircle2, UserRound, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { toast } from 'sonner'

const CATEGORIES = [
    { value: 'UTILITY', label: 'Aviso de pedido ou atendimento', hint: 'Confirmação, entrega, lembrete. A Meta aprova mais fácil e cobra menos.' },
    { value: 'MARKETING', label: 'Promoção ou oferta', hint: 'Desconto, novidade, chamar o cliente de volta.' },
    { value: 'AUTHENTICATION', label: 'Código de acesso', hint: 'Só para mandar código de verificação.' },
] as const

const inputClass = 'w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:border-purple-500 focus:ring-2 focus:ring-purple-500/10 transition-all'
const labelClass = 'text-xs font-semibold text-slate-600 ml-1'

/** Lista do que ainda falta para enviar (vazia = pode enviar). */
export function templateProblems(input: { name: string; bodyText: string; header: string; samples: Record<number, string>; buttons: string[] }): string[] {
    const problems: string[] = []
    const vars = variablesOf(input.bodyText)
    if (!input.name) problems.push('Dê um nome para o modelo.')
    else if (!/^[a-z0-9_]+$/.test(input.name)) problems.push('O nome só pode ter letras minúsculas, números e _.')
    if (!input.bodyText.trim()) problems.push('Escreva a mensagem.')
    if (!vars.every((n, i) => n === i + 1)) problems.push('Os campos variáveis precisam ir em ordem: {{1}}, depois {{2}}...')
    const missing = vars.filter(n => !input.samples[n]?.trim())
    if (missing.length) problems.push(`Preencha o exemplo de ${missing.map(n => `{{${n}}}`).join(', ')} (a Meta exige).`)
    const body = input.bodyText.trim()
    if (/^\{\{\d+\}\}/.test(body) || /\{\{\d+\}\}[.!?…"]*$/.test(body)) problems.push('A mensagem não pode começar nem terminar com {{1}}. Coloque um texto antes e depois.')
    if (/\{\{\d+\}\}/.test(input.header)) problems.push('O título não pode ter {{1}}.')
    if (input.header.length > 60) problems.push('O título pode ter no máximo 60 letras.')
    if (input.buttons.some(b => !b.trim())) problems.push('Escreva o texto do botão ou apague o botão vazio.')
    return problems
}

function variablesOf(text: string): number[] {
    const matches = text.match(/\{\{(\d+)\}\}/g) || []
    return Array.from(new Set(matches.map(m => parseInt(m.replace(/\D/g, ''), 10)))).sort((a, b) => a - b)
}

export function TabCriarTemplate({ onSuccess }: { onSuccess: () => void }) {
    const [name, setName] = useState('')
    const [category, setCategory] = useState<string>('UTILITY')
    const [header, setHeader] = useState('')
    const [bodyText, setBodyText] = useState('')
    const [footer, setFooter] = useState('')
    const [buttons, setButtons] = useState<string[]>([])
    const [samples, setSamples] = useState<Record<number, string>>({})
    const [loading, setLoading] = useState(false)

    const variableNumbers = variablesOf(bodyText)
    const problems = templateProblems({ name, bodyText, header, samples, buttons })
    const canSend = problems.length === 0 && !loading

    const insertVariable = () => {
        const next = (variableNumbers[variableNumbers.length - 1] || 0) + 1
        setBodyText(prev => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}{{${next}}}`)
    }

    const handleButtonChange = (idx: number, val: string) => {
        if (val.length > 25) return // limite da Meta
        setButtons(buttons.map((b, i) => (i === idx ? val : b)))
    }

    const handleSubmit = async () => {
        if (problems.length) return toast.error(problems[0])
        setLoading(true)
        try {
            const res = await fetch('/api/meta/templates/create', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    name, category, header, bodyText, footer,
                    buttons: buttons.filter(b => b.trim()),
                    samples: variableNumbers.map(num => samples[num]),
                }),
            })
            const data = await res.json().catch(() => ({}))
            if (!res.ok) toast.error(data.error || 'Não foi possível criar o modelo')
            else {
                toast.success('Modelo enviado para a Meta aprovar!')
                onSuccess()
            }
        } catch {
            toast.error('Sem conexão. Tente de novo.')
        } finally {
            setLoading(false)
        }
    }

    // Prévia com os exemplos no lugar de {{1}}, {{2}}...
    const previewParts = bodyText.split(/(\{\{\d+\}\})/)
    const selectedCategory = CATEGORIES.find(c => c.value === category)

    return (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 animate-in fade-in duration-500">
            {/* Formulário */}
            <div className="space-y-6">
                <div className="bg-white border border-slate-200 rounded-3xl p-6 space-y-5 shadow-sm">
                    <div className="flex items-center gap-3">
                        <Layout className="w-5 h-5 text-purple-500" />
                        <h2 className="text-lg font-bold text-slate-900">Dados do modelo</h2>
                    </div>

                    <div className="space-y-2">
                        <label className={labelClass}>Nome do modelo</label>
                        <input
                            type="text"
                            value={name}
                            onChange={e => setName(e.target.value.toLowerCase().replace(/\s/g, '_').replace(/[^a-z0-9_]/g, ''))}
                            placeholder="ex: aviso_pedido"
                            className={inputClass}
                        />
                        <p className="text-[11px] text-slate-500 ml-1">Só para você achar depois. O cliente não vê. Espaço vira _.</p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="space-y-2">
                            <label className={labelClass}>Tipo de mensagem</label>
                            <select value={category} onChange={e => setCategory(e.target.value)} className={cn(inputClass, 'cursor-pointer')}>
                                {CATEGORIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
                            </select>
                        </div>
                        <div className="space-y-2">
                            <label className={labelClass}>Idioma</label>
                            <div className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-500">Português (Brasil)</div>
                        </div>
                    </div>
                    {selectedCategory && <p className="text-[11px] text-slate-500 ml-1 -mt-2">{selectedCategory.hint}</p>}
                </div>

                <div className="bg-white border border-slate-200 rounded-3xl p-6 space-y-5 shadow-sm">
                    <div className="flex items-center gap-3">
                        <MessageSquare className="w-5 h-5 text-purple-500" />
                        <h2 className="text-lg font-bold text-slate-900">Mensagem</h2>
                    </div>

                    <div className="space-y-2">
                        <label className={labelClass}>Título <span className="font-normal text-slate-400">(opcional)</span></label>
                        <input type="text" value={header} onChange={e => setHeader(e.target.value)} placeholder="ex: Pedido recebido" className={inputClass} maxLength={60} />
                    </div>

                    <div className="space-y-2">
                        <div className="flex justify-between items-center gap-2">
                            <label className={labelClass}>Texto da mensagem *</label>
                            <button
                                type="button"
                                onClick={insertVariable}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-purple-50 text-purple-700 text-xs font-semibold hover:bg-purple-100 transition-all"
                            >
                                <UserRound className="w-3.5 h-3.5" /> Inserir campo (ex: nome)
                            </button>
                        </div>
                        <textarea
                            value={bodyText}
                            onChange={e => setBodyText(e.target.value)}
                            placeholder="ex: Olá {{1}}, seu pedido foi recebido e já está sendo separado. Qualquer dúvida é só responder aqui."
                            rows={5}
                            className={cn(inputClass, 'py-3 resize-none')}
                        />
                        <p className="text-[11px] text-slate-500 ml-1">{'{{1}}'} é um campo que muda em cada envio, como o nome do cliente.</p>
                    </div>

                    {variableNumbers.length > 0 && (
                        <div className="space-y-3 p-4 bg-amber-50 border border-amber-200 rounded-2xl">
                            <div className="flex items-start gap-2">
                                <AlertCircle className="w-4 h-4 text-amber-600 mt-0.5 shrink-0" />
                                <p className="text-xs font-semibold text-amber-800">A Meta pede um exemplo do que vai no lugar de cada campo. É só para ela avaliar.</p>
                            </div>
                            {variableNumbers.map(num => (
                                <div key={num} className="flex flex-col gap-1.5">
                                    <label className="text-[11px] font-semibold text-amber-900 ml-1">Exemplo para {'{{'}{num}{'}}'} *</label>
                                    <input
                                        type="text"
                                        value={samples[num] || ''}
                                        onChange={e => setSamples({ ...samples, [num]: e.target.value })}
                                        placeholder={num === 1 ? 'ex: Maria' : 'ex: Kit 2 unidades'}
                                        className={inputClass}
                                    />
                                </div>
                            ))}
                        </div>
                    )}

                    <div className="space-y-2">
                        <label className={labelClass}>Texto pequeno no final <span className="font-normal text-slate-400">(opcional)</span></label>
                        <input type="text" value={footer} onChange={e => setFooter(e.target.value)} placeholder="ex: CodControl" className={inputClass} maxLength={60} />
                    </div>

                    <div className="space-y-3">
                        <div className="flex items-center justify-between">
                            <label className={labelClass}>Botões de resposta <span className="font-normal text-slate-400">(opcional, até 3)</span></label>
                            <button
                                type="button"
                                onClick={() => buttons.length < 3 && setButtons([...buttons, ''])}
                                disabled={buttons.length >= 3}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-purple-50 text-purple-700 text-xs font-semibold hover:bg-purple-100 disabled:opacity-40 transition-all"
                            >
                                <Plus className="w-3.5 h-3.5" /> Botão
                            </button>
                        </div>
                        {buttons.map((btn, idx) => (
                            <div key={idx} className="flex gap-2">
                                <input
                                    type="text"
                                    value={btn}
                                    onChange={e => handleButtonChange(idx, e.target.value)}
                                    placeholder={`ex: ${idx === 0 ? 'Quero saber mais' : 'Falar com atendente'}`}
                                    className={inputClass}
                                />
                                <button
                                    type="button"
                                    onClick={() => setButtons(buttons.filter((_, i) => i !== idx))}
                                    aria-label="Apagar botão"
                                    className="p-2.5 rounded-xl bg-red-50 text-red-600 hover:bg-red-100 transition-all"
                                >
                                    <Trash2 className="w-4 h-4" />
                                </button>
                            </div>
                        ))}
                    </div>

                    {problems.length > 0 && (name || bodyText) && (
                        <ul className="space-y-1 p-3 bg-slate-50 border border-slate-200 rounded-xl">
                            {problems.map(p => (
                                <li key={p} className="text-xs text-slate-700 flex gap-2"><span className="text-amber-600">•</span>{p}</li>
                            ))}
                        </ul>
                    )}

                    <button
                        type="button"
                        onClick={handleSubmit}
                        disabled={!canSend}
                        className="w-full py-4 bg-purple-600 hover:bg-purple-700 disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed text-white font-bold rounded-2xl transition-all flex items-center justify-center gap-2"
                    >
                        {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5" />}
                        Enviar para a Meta aprovar
                    </button>
                </div>
            </div>

            {/* Prévia */}
            <div>
                <div className="sticky top-6 bg-white border border-slate-200 rounded-3xl p-6 space-y-6 shadow-sm">
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                            <Info className="w-5 h-5 text-purple-500" />
                            <h2 className="text-lg font-bold text-slate-900">Como o cliente vai ver</h2>
                        </div>
                    </div>

                    <div className="relative mx-auto w-full max-w-[320px] aspect-[9/16] bg-[#efeae2] rounded-[2.5rem] border-[8px] border-slate-800 shadow-xl overflow-hidden flex flex-col">
                        <div className="bg-[#075e54] p-4 pt-8 flex items-center gap-3">
                            <div className="w-8 h-8 rounded-full bg-white/20 flex items-center justify-center">
                                <CheckCircle2 className="w-4 h-4 text-white" />
                            </div>
                            <div className="flex-1">
                                <p className="text-xs font-bold text-white">Sua empresa</p>
                                <p className="text-[10px] text-white/70">online</p>
                            </div>
                        </div>

                        <div className="flex-1 p-3 overflow-y-auto space-y-1.5">
                            <div className="max-w-[88%] bg-white rounded-xl rounded-tl-none p-2.5 shadow-sm space-y-1">
                                {header && <p className="text-sm font-bold text-slate-900">{header}</p>}
                                <p className="text-sm text-slate-800 whitespace-pre-wrap break-words leading-relaxed">
                                    {bodyText ? previewParts.map((part, i) => {
                                        const m = part.match(/^\{\{(\d+)\}\}$/)
                                        if (!m) return part
                                        const sample = samples[parseInt(m[1], 10)]?.trim()
                                        return sample
                                            ? <span key={i} className="font-semibold">{sample}</span>
                                            : <span key={i} className="bg-amber-100 text-amber-800 px-1 rounded font-mono text-xs">{part}</span>
                                    }) : <span className="italic text-slate-400">Sua mensagem aparece aqui...</span>}
                                </p>
                                {footer && <p className="text-[11px] text-slate-500">{footer}</p>}
                                <p className="text-[9px] text-slate-400 text-right">12:00</p>
                            </div>
                            {buttons.filter(b => b.trim()).map((btn, i) => (
                                <div key={i} className="max-w-[88%] py-2 bg-white rounded-xl text-center text-[12px] font-semibold text-sky-600 shadow-sm">
                                    {btn}
                                </div>
                            ))}
                        </div>
                    </div>

                    <div className="bg-purple-50 border border-purple-100 p-4 rounded-2xl flex gap-3">
                        <AlertCircle className="w-4 h-4 text-purple-600 shrink-0 mt-0.5" />
                        <div className="space-y-1">
                            <p className="text-xs font-bold text-purple-800">Como funciona</p>
                            <p className="text-[11px] text-slate-600 leading-relaxed">
                                A Meta confere o modelo antes de liberar, geralmente em alguns minutos. Depois de aprovado, ele aparece na aba Templates e pode ser usado para chamar clientes fora das 24 horas.
                            </p>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    )
}
