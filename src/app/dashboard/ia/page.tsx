'use client'
import { useState, useEffect } from 'react'
import Link from 'next/link'
import { supabase } from '@/lib/supabase'
import { toast } from 'sonner'
import { Brain, Save, Loader2, Plus, Trash2, ToggleLeft, ToggleRight, Eye, EyeOff, Sparkles, X, Target, Heart, Tag, Info, UserPen, Settings, FlaskConical, LayoutTemplate } from 'lucide-react'
import { isInstanceOnline } from '@/lib/dashboard-metrics'
import { PageShell, PageHeader, cardClass, buttonClass } from '@/components/ui/page'
import { SaleModePicker, OWN_WAY_TEMPLATE, useSaleMode } from '../components/BusinessTypeCard'
import { DEFAULT_INSTRUCTIONS } from '@/services/templates/business-templates'

interface AiConfig {
    id?: string
    instance_id: string | null
    bot_name: string
    system_prompt: string
    tone: 'professional' | 'friendly' | 'casual' | 'formal'
    language: string
    is_active: boolean
    audio_enabled: boolean
    voice_id: string
}

interface Instance {
    id: string
    instance_name: string
    display_name: string | null
    status: string
    provider_type?: string | null
    meta_status?: string | null
}

const tones = [
    { value: 'professional', label: '💼 Profissional', desc: 'Formal e objetivo' },
    { value: 'friendly', label: '😊 Amigável', desc: 'Caloroso e próximo' },
    { value: 'casual', label: '😎 Casual', desc: 'Descontraído e informal' },
    { value: 'formal', label: '🎩 Formal', desc: 'Muito formal e respeitoso' },
]

export default function IAPage() {
    const [instances, setInstances] = useState<Instance[]>([])
    const [configs, setConfigs] = useState<AiConfig[]>([])
    const [openaiKey, setOpenaiKey] = useState('')
    const [showKey, setShowKey] = useState(false)
    const [saving, setSaving] = useState(false)
    const [savingKey, setSavingKey] = useState(false)
    const [playingVoiceId, setPlayingVoiceId] = useState<string | null>(null)
    const [loading, setLoading] = useState(true)
    const [generating, setGenerating] = useState(false)
    const [activeTab, setActiveTab] = useState<string>('global')
    const [showWizard, setShowWizard] = useState(false)
    // "Como você vende?" da conta (vale nas conversas sem ficha de produto).
    const saleMode = useSaleMode()
    const [wizardData, setWizardData] = useState({
        productName: '',
        productResolves: '',
        benefits: '',
        prices: '',
        commonObjections: '',
        sellerName: '',
        closing: '',
        tone: 'Amigável e Vendedora'
    })

    useEffect(() => {
        const load = async () => {
            const { data: { user } } = await supabase.auth.getUser()
            if (!user) return
            const [instancesRes, configsRes, profileRes] = await Promise.all([
                supabase.from('whatsapp_instances').select('*').eq('user_id', user.id).neq('provider_type', 'INSTAGRAM'),
                supabase.from('ai_configurations').select('*').eq('user_id', user.id),
                supabase.from('profiles').select('openai_api_key').eq('id', user.id).single(),
            ])
            setInstances(instancesRes.data || [])
            setConfigs(configsRes.data || [])
            setOpenaiKey(profileRes.data?.openai_api_key || '')
            setLoading(false)
        }
        load()
    }, [])

    const playSample = async (voiceId: string) => {
        if (playingVoiceId) return;
        setPlayingVoiceId(voiceId);
        const toastId = toast.loading('Gerando amostra de voz...');
        try {
            const res = await fetch('/api/whatsapp/voice-preview', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ voiceId })
            });

            const data = await res.json();
            if (!res.ok || !data.success) {
                throw new Error(data.error || 'Erro ao gerar amostra de voz');
            }

            toast.dismiss(toastId);
            const audio = new Audio("data:audio/mp3;base64," + data.audioB64);
            audio.play().catch(() => toast.error('Erro ao reproduzir amostra.'));
        } catch (err: any) {
            toast.dismiss(toastId);
            toast.error(err.message || 'Erro ao reproduzir amostra.');
        } finally {
            setPlayingVoiceId(null);
        }
    }

    const getConfigForInstance = (instanceId: string | null): AiConfig => {
        const existing = configs.find(c => c.instance_id === instanceId)
        return existing || {
            instance_id: instanceId,
            bot_name: 'Assistente IA',
            system_prompt: DEFAULT_INSTRUCTIONS,
            tone: 'professional',
            language: 'pt-BR',
            is_active: true,
            audio_enabled: false,
            voice_id: 'marin',
        }
    }

    const currentConfig = getConfigForInstance(activeTab === 'global' ? null : activeTab)

    const handleSave = async () => {
        if (loading) return
        setSaving(true)
        try {
            const { data: { user } } = await supabase.auth.getUser()
            if (!user) return
            const config = currentConfig
            
            // Usar UPSERT para evitar duplicatas por user_id e instance_id
            const { data, error } = await supabase.from('ai_configurations').upsert({
                id: config.id,
                user_id: user.id,
                instance_id: config.instance_id,
                bot_name: config.bot_name,
                system_prompt: config.system_prompt,
                tone: config.tone,
                language: config.language,
                is_active: config.is_active,
                audio_enabled: config.audio_enabled,
                voice_id: config.voice_id,
                updated_at: new Date().toISOString()
            }).select().single()

            if (error) throw error
            
            setConfigs(prev => {
                const idx = prev.findIndex(c => c.instance_id === config.instance_id)
                if (idx >= 0) {
                    const updated = [...prev]
                    updated[idx] = data
                    return updated
                }
                return [...prev, data]
            })
            
            toast.success('Configuração de IA salva!')
        } catch (error: any) {
            toast.error(error.message)
        } finally {
            setSaving(false)
        }
    }

    const updateConfig = (field: keyof AiConfig, value: any) => {
        const config = currentConfig
        const newConfig = { ...config, [field]: value }
        setConfigs(prev => {
            const idx = prev.findIndex(c => c.instance_id === newConfig.instance_id)
            if (idx >= 0) { const updated = [...prev]; updated[idx] = newConfig; return updated }
            return [...prev, newConfig]
        })
    }

    const handleGeneratePrompt = async () => {
        // Quem usa Créditos CodControl não tem chave própria: o servidor é que confere o saldo.
        if (!wizardData.productName || !wizardData.productResolves) {
            toast.error('Preencha pelo menos o nome e o que o produto resolve!')
            return
        }

        setGenerating(true)
        try {
            const res = await fetch('/api/whatsapp/generate-prompt', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ...wizardData, saleMode: saleMode.value }),
            })
            const data = await res.json()
            if (!res.ok) throw new Error(data.error || 'Erro ao gerar prompt')

            updateConfig('system_prompt', data.prompt)
            toast.success('Prompt de Elite gerado com sucesso!')
            setShowWizard(false)
        } catch (error: any) {
            toast.error(error.message)
        } finally {
            setGenerating(false)
        }
    }

    const handleToggleActive = async () => {
        if (loading) return
        const newValue = !currentConfig.is_active
        updateConfig('is_active', newValue)

        try {
            const { data: { user } } = await supabase.auth.getUser()
            if (!user) return
            const config = currentConfig

            const { data, error } = await supabase.from('ai_configurations').upsert({
                id: config.id,
                user_id: user.id,
                instance_id: config.instance_id,
                bot_name: config.bot_name,
                system_prompt: config.system_prompt,
                tone: config.tone,
                language: config.language,
                is_active: newValue,
                audio_enabled: config.audio_enabled,
                voice_id: config.voice_id,
                updated_at: new Date().toISOString()
            }).select().single()

            if (error) throw error
            
            setConfigs(prev => {
                const idx = prev.findIndex(c => c.instance_id === config.instance_id)
                if (idx >= 0) {
                    const updated = [...prev]
                    updated[idx] = data
                    return updated
                }
                return [...prev, data]
            })

            toast.success(newValue ? 'IA ativada! Respondendo mensagens.' : 'IA desativada. Não vai mais responder.')
        } catch (error: any) {
            updateConfig('is_active', !newValue)
            toast.error(`Erro ao alterar estado: ${error.message}`)
        }
    }

    const handleSaveKey = async () => {
        setSavingKey(true)
        try {
            const { data: { user } } = await supabase.auth.getUser()
            if (!user) {
                toast.error('Usuário não autenticado')
                return
            }
            const { error } = await supabase.from('profiles').update({ openai_api_key: openaiKey }).eq('id', user.id)
            if (error) throw error
            toast.success('API Key salva com sucesso!')
        } catch (error: any) {
            console.error('Erro ao salvar chave:', error)
            toast.error(`Erro ao salvar API Key: ${error.message}`)
        } finally {
            setSavingKey(false)
        }
    }

    if (loading) return (
        <div className="p-8 flex items-center justify-center h-64">
            <Loader2 className="w-6 h-6 text-emerald-600 animate-spin" />
        </div>
    )

    return (
        <PageShell className="max-w-[1100px]">
            <PageHeader
                title="Atendente IA"
                description="Como a IA conversa com seus clientes: nome, jeito de falar, voz e instruções. Dá para ter uma configuração para cada WhatsApp."
                actions={
                    <>
                        <Link href="/dashboard/ia/modelos" className={buttonClass.secondary}>
                            <LayoutTemplate className="w-4 h-4" /> Modelos prontos
                        </Link>
                        <Link href="/dashboard/ia/testar" className={buttonClass.secondary}>
                            <FlaskConical className="w-4 h-4" /> Testar minha IA
                        </Link>
                    </>
                }
            />

            {/* Como a IA é paga: Créditos CodControl ou chave própria (tela Créditos de IA) */}
            <div className={`${cardClass} p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4`}>
                <div>
                    <h2 className="font-semibold text-slate-900 mb-1 text-base">Como a IA é paga</h2>
                    <p className="text-slate-500 text-sm">Recarregue <strong>Créditos CodControl</strong> (o jeito fácil, sem configurar nada) ou use a <strong>sua própria chave da OpenAI</strong>. Tudo fica na tela Créditos de IA.</p>
                </div>
                <a href="/dashboard/creditos" className={buttonClass.primary}>Abrir Créditos de IA</a>
            </div>

            {/* Como você vende? vale para a conta; a ficha do produto da campanha manda quando existir */}
            {saleMode.ready && (
                <div className={`${cardClass} p-5 sm:p-6 space-y-3`}>
                    <div>
                        <h2 className="font-semibold text-slate-900 mb-1 text-base">Como você vende?</h2>
                        <p className="text-slate-500 text-sm">A IA atende assim em toda a conta. Se o produto da campanha tiver ficha, vale o que estiver marcado na ficha.</p>
                    </div>
                    <SaleModePicker value={saleMode.value} saving={saleMode.saving} onChoose={saleMode.choose} />
                    {saleMode.value === 'livre' && (
                        <p className="text-sm text-emerald-800 bg-emerald-50 rounded-lg p-3">
                            Escreva em <strong>Instruções da IA</strong> (logo abaixo) como você entrega, como o cliente paga, o que pedir para fechar e o que não fazer. A IA segue isso, e o pedido confirmado aparece em Pedidos.
                        </p>
                    )}
                </div>
            )}

            {/* Tab selector */}
            <div className="flex gap-2 overflow-x-auto pb-1">
                <button
                    onClick={() => setActiveTab('global')}
                    className={`h-9 px-3.5 rounded-lg text-[13px] font-medium whitespace-nowrap transition-all ${activeTab === 'global' ? 'bg-emerald-600 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'}`}
                >
                    Configuração geral
                </button>
                {instances.map(inst => (
                    <button
                        key={inst.id}
                        onClick={() => setActiveTab(inst.id)}
                        className={`h-9 px-3.5 rounded-lg text-[13px] font-medium whitespace-nowrap transition-all flex items-center gap-2 ${activeTab === inst.id ? 'bg-emerald-600 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'}`}
                    >
                        <div className={`w-2 h-2 rounded-full ${isInstanceOnline(inst) ? 'bg-emerald-400' : 'bg-slate-300'}`} />
                        {inst.display_name || inst.instance_name}
                    </button>
                ))}
            </div>

            {/* Config Form */}
            <div className={`${cardClass} p-5 sm:p-6 space-y-6`}>
                <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-4">
                    <h2 className="font-semibold text-slate-900 text-base">
                        {activeTab === 'global' ? 'Configuração geral' : instances.find(i => i.id === activeTab)?.display_name || 'Instância'}
                    </h2>
                    <button
                        onClick={handleToggleActive}
                        className={`flex items-center gap-2 px-3 h-8 rounded-lg text-xs font-medium transition-colors border shrink-0 ${currentConfig.is_active ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-rose-50 text-rose-700 border-rose-200'}`}
                    >
                        {currentConfig.is_active ? <ToggleRight className="w-4 h-4 text-emerald-600" /> : <ToggleLeft className="w-4 h-4 text-rose-600" />}
                        {currentConfig.is_active ? 'IA ligada' : 'IA desligada'}
                    </button>
                </div>

                {/* Bot Name */}
                <div>
                    <label className="block text-[13px] font-medium text-slate-700 mb-1.5">Nome da atendente</label>
                    <input
                        value={currentConfig.bot_name}
                        onChange={(e) => updateConfig('bot_name', e.target.value)}
                        placeholder="Assistente IA"
                        className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 h-9 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 focus:bg-white text-sm"
                    />
                </div>

                {/* Tone */}
                <div>
                    <label className="block text-[13px] font-medium text-slate-700 mb-2">Jeito de falar</label>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
                        {tones.map(t => (
                            <button
                                key={t.value}
                                onClick={() => updateConfig('tone', t.value)}
                                className={`p-3 rounded-lg border text-left transition-colors ${currentConfig.tone === t.value ? 'border-emerald-500 bg-emerald-50/70 ring-1 ring-emerald-500' : 'border-slate-200 bg-white hover:border-slate-300'}`}
                            >
                                <div className="text-[13px] font-medium text-slate-900">{t.label}</div>
                                <div className="text-xs text-slate-500 mt-0.5">{t.desc}</div>
                            </button>
                        ))}
                    </div>
                </div>

                {/* Language */}
                <div>
                    <label className="block text-[13px] font-medium text-slate-700 mb-1.5">Idioma</label>
                    <select
                        value={currentConfig.language}
                        onChange={(e) => updateConfig('language', e.target.value)}
                        className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 h-9 text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 focus:bg-white text-sm"
                    >
                        <option value="pt-BR">🇧🇷 Português (Brasil)</option>
                    </select>
                </div>

                {/* Voice Selection */}
                <div className="pt-4 border-t border-slate-100">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                        <div>
                            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                                Voz da atendente
                            </h3>
                            <p className="text-xs text-slate-500 mt-0.5">Escolha a voz que será usada quando o cliente solicitar áudio.</p>
                        </div>
                        <button
                            onClick={() => updateConfig('audio_enabled', !currentConfig.audio_enabled)}
                            className={`flex items-center gap-2 px-3 h-8 rounded-lg text-xs font-medium transition-colors border self-start sm:self-auto ${currentConfig.audio_enabled ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-500 border-slate-200'}`}
                        >
                            {currentConfig.audio_enabled ? <ToggleRight className="w-4 h-4 text-emerald-600" /> : <ToggleLeft className="w-4 h-4 text-slate-400" />}
                            {currentConfig.audio_enabled ? 'Respostas em áudio ligadas' : 'Áudio desligado'}
                        </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {/* Femininas */}
                        <div className="space-y-2">
                            <span className="text-xs font-medium text-slate-500">Vozes femininas</span>
                            {[
                                { id: 'marin', name: 'Marin ⭐ (Recomendada)', desc: 'Excelente sotaque e dicção natural' },
                                { id: 'nova', name: 'Nova', desc: 'Energética e vibrante' },
                                { id: 'shimmer', name: 'Shimmer', desc: 'Suave e profissional' },
                                { id: 'coral', name: 'Coral', desc: 'Amigável e clara' },
                                { id: 'sage', name: 'Sage', desc: 'Quente e atenciosa' }
                            ].map(v => (
                                <div key={v.id} className={`flex items-center justify-between p-3 rounded-lg border transition-colors ${currentConfig.voice_id === v.id ? 'border-emerald-500 bg-emerald-50/60 ring-1 ring-emerald-500' : 'border-slate-200 bg-white hover:border-slate-300'}`}>
                                    <div onClick={() => updateConfig('voice_id', v.id)} className="flex-1 cursor-pointer">
                                        <div className="text-[13px] font-medium text-slate-900">{v.name}</div>
                                        <div className="text-xs text-slate-500">{v.desc}</div>
                                    </div>
                                    <button 
                                        onClick={() => playSample(v.id)}
                                        disabled={playingVoiceId !== null}
                                        className="p-2 hover:bg-emerald-100 rounded-lg text-emerald-600 transition-colors disabled:opacity-50"
                                        title="Ouvir amostra"
                                    >
                                        {playingVoiceId === v.id ? (
                                            <Loader2 className="w-4 h-4 animate-spin" />
                                        ) : (
                                            <Eye className="w-4 h-4" />
                                        )}
                                    </button>
                                </div>
                            ))}
                        </div>

                        {/* Masculinas */}
                        <div className="space-y-2">
                            <span className="text-xs font-medium text-slate-500">Vozes masculinas</span>
                            {[
                                { id: 'cedar', name: 'Cedar ⭐ (Recomendada)', desc: 'Excelente sotaque e clareza natural' },
                                { id: 'echo', name: 'Echo', desc: 'Confiante e maduro' },
                                { id: 'ash', name: 'Ash', desc: 'Sério e direto' },
                                { id: 'alloy', name: 'Alloy', desc: 'Equilibrada e neutra' },
                                { id: 'onyx', name: 'Onyx', desc: 'Robusta e confiante' },
                                { id: 'fable', name: 'Fable', desc: 'Narrador expressivo' }
                            ].map(v => (
                                <div key={v.id} className={`flex items-center justify-between p-3 rounded-lg border transition-colors ${currentConfig.voice_id === v.id ? 'border-emerald-500 bg-emerald-50/60 ring-1 ring-emerald-500' : 'border-slate-200 bg-white hover:border-slate-300'}`}>
                                    <div onClick={() => updateConfig('voice_id', v.id)} className="flex-1 cursor-pointer">
                                        <div className="text-[13px] font-medium text-slate-900">{v.name}</div>
                                        <div className="text-xs text-slate-500">{v.desc}</div>
                                    </div>
                                    <button 
                                        onClick={() => playSample(v.id)}
                                        disabled={playingVoiceId !== null}
                                        className="p-2 hover:bg-emerald-100 rounded-lg text-emerald-600 transition-colors disabled:opacity-50"
                                        title="Ouvir amostra"
                                    >
                                        {playingVoiceId === v.id ? (
                                            <Loader2 className="w-4 h-4 animate-spin" />
                                        ) : (
                                            <Eye className="w-4 h-4" />
                                        )}
                                    </button>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>

                {/* System Prompt */}
                <div className="pt-4 border-t border-slate-100">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                        <label className="block text-[13px] font-medium text-slate-700">Instruções da IA</label>
                        {saleMode.value === 'livre' && !currentConfig.system_prompt.includes('COMO EU VENDO') && (
                            <button
                                type="button"
                                onClick={() => updateConfig('system_prompt', [currentConfig.system_prompt.trim(), OWN_WAY_TEMPLATE].filter(Boolean).join('\n\n'))}
                                className="ml-auto text-xs font-medium bg-white border border-slate-200 text-slate-600 px-3 h-8 rounded-lg hover:bg-slate-50 transition-colors"
                            >
                                Colocar perguntas-guia
                            </button>
                        )}
                        <button
                            onClick={() => setShowWizard(true)}
                            className="text-xs font-medium bg-emerald-50 border border-emerald-200 text-emerald-700 px-3 h-8 rounded-lg flex items-center gap-1.5 hover:bg-emerald-100 transition-colors"
                        >
                            <Sparkles className="w-3.5 h-3.5 text-emerald-600" /> Montar instruções com ajuda
                        </button>
                    </div>
                    <p className="text-xs text-slate-500 mb-3">Instruções de como a IA deve se comportar, saudações, tabela de preços e regras de atendimento.</p>
                    <textarea
                        value={currentConfig.system_prompt}
                        onChange={(e) => updateConfig('system_prompt', e.target.value)}
                        rows={10}
                        placeholder={DEFAULT_INSTRUCTIONS}
                        className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-3 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 focus:bg-white text-sm font-mono leading-relaxed resize-y"
                    />
                    <p className="text-xs text-slate-400 mt-1.5 text-right tabular-nums">{currentConfig.system_prompt.length} caracteres</p>
                </div>

                {/* Save Button */}
                <button
                    onClick={handleSave}
                    disabled={saving}
                    className={`${buttonClass.primary} w-full h-10`}
                >
                    {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                    {saving ? 'Salvando...' : 'Salvar configuração'}
                </button>
            </div>

            {/* Elite Sales Wizard Modal */}
            {showWizard && (
                <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-[130] flex items-center justify-center p-4">
                    <div className="bg-white border border-slate-200 rounded-xl shadow-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto animate-slide-up">
                        <div className="sticky top-0 bg-white/95 backdrop-blur-sm px-5 py-4 border-b border-slate-100 flex items-center justify-between z-10">
                            <div className="flex items-center gap-3">
                                <div className="w-9 h-9 bg-emerald-50 ring-1 ring-emerald-100 rounded-lg flex items-center justify-center">
                                    <Sparkles className="w-[18px] h-[18px] text-emerald-600" />
                                </div>
                                <div>
                                    <h2 className="text-base font-semibold text-slate-900">Montar instruções da IA</h2>
                                    <p className="text-slate-500 text-xs">Responda o básico do produto e a IA escreve as instruções de venda.</p>
                                </div>
                            </div>
                            <button onClick={() => setShowWizard(false)} className="text-slate-400 hover:text-slate-700 p-2 hover:bg-slate-100 rounded-lg transition-colors">
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        <div className="p-5 space-y-5">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <div>
                                    <label className="flex items-center gap-2 text-[13px] font-medium text-slate-700 mb-1.5">
                                        <Tag className="w-4 h-4 text-emerald-600" /> Nome do Produto
                                    </label>
                                    <input
                                        value={wizardData.productName}
                                        onChange={(e) => setWizardData({ ...wizardData, productName: e.target.value })}
                                        placeholder="Ex: Liso Mágico Premium"
                                        className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition-colors text-sm"
                                    />
                                </div>
                                <div>
                                    <label className="flex items-center gap-2 text-[13px] font-medium text-slate-700 mb-1.5">
                                        <UserPen className="w-4 h-4 text-emerald-600" /> Nome da Atendente (IA)
                                    </label>
                                    <input
                                        value={wizardData.sellerName}
                                        onChange={(e) => setWizardData({ ...wizardData, sellerName: e.target.value })}
                                        placeholder="Ex: Camila"
                                        className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition-colors text-sm"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="flex items-center gap-2 text-[13px] font-medium text-slate-700 mb-1.5">
                                    <Target className="w-4 h-4 text-emerald-600" /> O que o produto resolve? (A Dor)
                                </label>
                                <textarea
                                    value={wizardData.productResolves}
                                    onChange={(e) => setWizardData({ ...wizardData, productResolves: e.target.value })}
                                    placeholder="Ex: Resolve o problema de cabelos rebeldes, frizz e falta de brilho em casa."
                                    rows={2}
                                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition-colors text-sm"
                                />
                            </div>

                            <div>
                                <label className="flex items-center gap-2 text-[13px] font-medium text-slate-700 mb-1.5">
                                    <Heart className="w-4 h-4 text-emerald-600" /> Principais Benefícios (um por linha)
                                </label>
                                <textarea
                                    value={wizardData.benefits}
                                    onChange={(e) => setWizardData({ ...wizardData, benefits: e.target.value })}
                                    placeholder="Ex: Liso perfeito em 30 min, Não arde o olho, Sem formol..."
                                    rows={3}
                                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition-colors text-sm"
                                />
                            </div>

                            <div>
                                <label className="flex items-center gap-2 text-[13px] font-medium text-slate-700 mb-1.5">
                                    <Info className="w-4 h-4 text-emerald-600" /> Preços e Promoções (Kits)
                                </label>
                                <textarea
                                    value={wizardData.prices}
                                    onChange={(e) => setWizardData({ ...wizardData, prices: e.target.value })}
                                    placeholder="Ex: Kit 1 un por R$149, Kit 2 un (Campeão) por R$197..."
                                    rows={3}
                                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition-colors text-sm"
                                />
                            </div>

                            <div>
                                <label className="flex items-center gap-2 text-[13px] font-medium text-slate-700 mb-1.5">
                                    <Target className="w-4 h-4 text-emerald-600" /> Objeções Comuns (um por linha)
                                </label>
                                <textarea
                                    value={wizardData.commonObjections}
                                    onChange={(e) => setWizardData({ ...wizardData, commonObjections: e.target.value })}
                                    placeholder="Ex: Tá caro, Vou falar com meu marido, É seguro?..."
                                    rows={3}
                                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition-colors text-sm"
                                />
                            </div>

                            <div>
                                <label className="flex items-center gap-2 text-[13px] font-medium text-slate-700 mb-1.5">
                                    <Settings className="w-4 h-4 text-emerald-600" /> Como você fecha a venda?
                                </label>
                                <textarea
                                    value={wizardData.closing}
                                    onChange={(e) => setWizardData({ ...wizardData, closing: e.target.value })}
                                    placeholder="Ex: envio pelos Correios, o cliente paga depois que receber. No final, pedir nome completo, endereço com CEP e CPF."
                                    rows={3}
                                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition-colors text-sm"
                                />
                            </div>

                            <div className="bg-emerald-50 rounded-lg p-4 flex gap-3 text-sm text-emerald-800">
                                <Info className="w-5 h-5 shrink-0 mt-0.5" />
                                <p>A IA junta essas informações com técnicas de venda, fechando do jeito que você explicou.</p>
                            </div>
                        </div>

                        <div className="px-5 py-4 border-t border-slate-100 flex gap-2 sticky bottom-0 bg-white/95 backdrop-blur-sm">
                            <button
                                onClick={() => setShowWizard(false)}
                                className={`${buttonClass.secondary} flex-1 h-10`}
                            >
                                Cancelar
                            </button>
                            <button
                                onClick={handleGeneratePrompt}
                                disabled={generating}
                                className={`${buttonClass.primary} flex-[2] h-10`}
                            >
                                {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                                {generating ? 'Escrevendo...' : 'Montar instruções'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </PageShell>
    )
}

