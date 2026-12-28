'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { ArrowLeft, Loader2, Printer, Scissors, Stethoscope, Store, FlaskConical } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { PageShell, PageHeader, cardClass, buttonClass } from '@/components/ui/page'
import { BUSINESS_TEMPLATES, DEFAULT_INSTRUCTIONS, type BusinessTemplate, type TemplateId } from '@/services/templates/business-templates'

const ICONS: Record<TemplateId, typeof Store> = { loja: Store, salao: Scissors, clinica: Stethoscope, grafica: Printer }

const inputClass = 'w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition-colors text-sm'

interface Number_ { id: string; display_name: string | null; instance_name: string }
interface Config {
    id: string
    instance_id: string | null
    bot_name: string | null
    system_prompt: string | null
    is_active: boolean | null
    audio_enabled: boolean | null
    voice_id: string | null
}

export default function ModelosPage() {
    const router = useRouter()
    const [template, setTemplate] = useState<BusinessTemplate | null>(null)
    const [values, setValues] = useState<Record<string, string>>({})
    const [numbers, setNumbers] = useState<Number_[]>([])
    const [configs, setConfigs] = useState<Config[]>([])
    const [activeCampaigns, setActiveCampaigns] = useState(0)
    const [target, setTarget] = useState('')
    const [loading, setLoading] = useState(true)
    const [saving, setSaving] = useState(false)

    useEffect(() => {
        void (async () => {
            const { data: { user } } = await supabase.auth.getUser()
            if (!user) return
            const [nums, cfgs, camps] = await Promise.all([
                supabase.from('whatsapp_instances').select('id, display_name, instance_name').eq('user_id', user.id).neq('provider_type', 'INSTAGRAM').order('created_at'),
                supabase.from('ai_configurations').select('id, instance_id, bot_name, system_prompt, is_active, audio_enabled, voice_id').eq('user_id', user.id),
                supabase.from('campaigns').select('id', { count: 'exact', head: true }).eq('user_id', user.id).eq('is_active', true),
            ])
            const list = (nums.data as Number_[]) || []
            const all = (cfgs.data as Config[]) || []
            setNumbers(list)
            setConfigs(all)
            setActiveCampaigns(camps.count || 0)
            // Um número só, com regras próprias: é nele que o modelo entra.
            if (list.length === 1 && all.some(c => c.instance_id === list[0].id)) setTarget(list[0].id)
            setLoading(false)
        })()
    }, [])

    const choose = (t: BusinessTemplate) => {
        setTemplate(t)
        window.scrollTo({ top: 0 })
    }

    const name = (values.nome || '').trim()
    const manual = template ? template.build(values) : ''
    const existing = configs.find(c => (c.instance_id || '') === target)
    const showTarget = numbers.length > 1 || configs.some(c => c.instance_id)

    const save = async () => {
        if (!template || saving) return
        if (!name) { toast.error(`Preencha o campo "${template.fields[0].label}".`); return }
        const current = (existing?.system_prompt || '').trim()
        if (current && current !== DEFAULT_INSTRUCTIONS.trim() && current !== manual.trim()
            && !window.confirm('Isso troca as instruções que a IA usa hoje. As antigas ficam guardadas em "Histórico das regras". Continuar?')) return
        setSaving(true)
        try {
            const { data: { user } } = await supabase.auth.getUser()
            if (!user) throw new Error('Entre de novo na sua conta.')
            const { error } = await supabase.from('ai_configurations').upsert({
                id: existing?.id,
                user_id: user.id,
                instance_id: target || null,
                bot_name: (values.atendente || '').trim() || existing?.bot_name || 'Assistente IA',
                system_prompt: manual,
                tone: 'friendly',
                language: 'pt-BR',
                is_active: existing?.is_active ?? true,
                audio_enabled: existing?.audio_enabled ?? false,
                voice_id: existing?.voice_id || 'marin',
                updated_at: new Date().toISOString(),
            }).select('id').single()
            if (error) throw error
            const { error: modeError } = await supabase.from('profiles').update({ business_type: template.saleMode }).eq('id', user.id)
            if (modeError) throw modeError
            toast.success('Pronto! Agora converse como se você fosse um cliente.')
            router.push(`/dashboard/ia/testar?modelo=${template.id}${target ? `&numero=${target}` : ''}`)
        } catch (e) {
            console.error('Erro ao salvar o modelo:', e)
            toast.error('Não consegui salvar. Tente de novo.')
            setSaving(false)
        }
    }

    return (
        <PageShell className="max-w-3xl">
            <PageHeader
                title="Modelos prontos"
                description="Escolha o seu tipo de negócio e responda o básico. A IA já sabe como atender, e você testa na hora."
                actions={
                    <Link href="/dashboard/ia" className={buttonClass.secondary}>
                        <ArrowLeft className="w-4 h-4" /> Atendente IA
                    </Link>
                }
            />

            {loading ? (
                <div className="h-40 flex items-center justify-center"><Loader2 className="w-6 h-6 text-emerald-600 animate-spin" /></div>
            ) : !template ? (
                <div className="grid sm:grid-cols-2 gap-3">
                    {BUSINESS_TEMPLATES.map(t => {
                        const Icon = ICONS[t.id]
                        return (
                            <button key={t.id} type="button" onClick={() => choose(t)}
                                className={`${cardClass} text-left p-5 hover:border-emerald-500 hover:bg-emerald-50/50 transition`}>
                                <span className="w-10 h-10 mb-3 rounded-lg bg-emerald-50 ring-1 ring-emerald-100 flex items-center justify-center">
                                    <Icon className="w-5 h-5 text-emerald-600" />
                                </span>
                                <span className="block font-semibold text-slate-900">{t.title}</span>
                                <span className="block text-sm text-slate-500 mt-1">{t.hint}</span>
                            </button>
                        )
                    })}
                </div>
            ) : (
                <div className={`${cardClass} p-5 sm:p-6 space-y-4`}>
                    <div className="flex items-center justify-between gap-3">
                        <h2 className="font-semibold text-slate-900">{template.title}</h2>
                        <button type="button" onClick={() => setTemplate(null)} className="text-sm text-emerald-700 hover:underline">Trocar de modelo</button>
                    </div>
                    <p className="text-sm text-slate-500">Deixe em branco o que não quiser informar: o que não estiver aqui, a IA diz que vai confirmar com a equipe.</p>

                    {template.fields.map(f => (
                        <div key={f.id}>
                            <label htmlFor={f.id} className="block text-[13px] font-medium text-slate-700 mb-1.5">{f.label}</label>
                            {f.rows ? (
                                <textarea id={f.id} rows={f.rows} placeholder={f.placeholder} value={values[f.id] || ''}
                                    onChange={e => setValues({ ...values, [f.id]: e.target.value })} className={inputClass} />
                            ) : (
                                <input id={f.id} placeholder={f.placeholder} value={values[f.id] || ''}
                                    onChange={e => setValues({ ...values, [f.id]: e.target.value })} className={inputClass} />
                            )}
                        </div>
                    ))}

                    {showTarget && (
                        <div>
                            <label htmlFor="target" className="block text-[13px] font-medium text-slate-700 mb-1.5">Para qual WhatsApp?</label>
                            <select id="target" value={target} onChange={e => setTarget(e.target.value)} className={inputClass}>
                                <option value="">Todos (configuração geral)</option>
                                {numbers.map(n => <option key={n.id} value={n.id}>{n.display_name || n.instance_name}</option>)}
                            </select>
                            {!target && configs.some(c => c.instance_id) && (
                                <p className="text-xs text-amber-700 mt-1.5">Um número seu tem configuração própria e continua com ela. Para mudar, escolha o número.</p>
                            )}
                        </div>
                    )}

                    <details className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                        <summary className="text-sm font-medium text-slate-700 cursor-pointer">Ver o que a IA vai receber</summary>
                        <pre className="mt-3 whitespace-pre-wrap text-xs text-slate-600 font-sans leading-relaxed">{manual}</pre>
                    </details>

                    {activeCampaigns > 0 && (
                        <p className="text-xs text-amber-700">Você tem campanha ligada: nas conversas dela vale o manual da campanha.</p>
                    )}

                    <button type="button" onClick={save} disabled={saving} className={`${buttonClass.primary} w-full h-10`}>
                        {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <FlaskConical className="w-4 h-4" />}
                        {saving ? 'Salvando...' : 'Salvar e testar'}
                    </button>
                    <p className="text-xs text-slate-400">Depois de salvar, a IA passa a atender assim no WhatsApp. Dá para ajustar quando quiser em Atendente IA.</p>
                </div>
            )}
        </PageShell>
    )
}
