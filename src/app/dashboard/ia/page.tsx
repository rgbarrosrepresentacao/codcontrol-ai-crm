'use client'
import { useState, useEffect } from 'react'
import { supabase } from '@/lib/supabase'
import { toast } from 'sonner'
import { Brain, Save, Loader2, Plus, Trash2, ToggleLeft, ToggleRight, Eye, EyeOff, Sparkles, X, Target, Heart, Tag, Info, UserPen, Settings } from 'lucide-react'
import LogzzConfig from './LogzzConfig'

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
}

const tones = [
    { value: 'professional', label: '💼 Profissional', desc: 'Formal e objetivo' },
    { value: 'friendly', label: '😊 Amigável', desc: 'Caloroso e próximo' },
    { value: 'casual', label: '😎 Casual', desc: 'Descontraído e informal' },
    { value: 'formal', label: '🎩 Formal', desc: 'Muito formal e respeitoso' },
]

const defaultPrompt = `Você é um assistente virtual prestativo e eficiente. Seu objetivo é ajudar os clientes com suas dúvidas e necessidades de forma clara e objetiva.

Diretrizes:
- Seja sempre educado e respeitoso
- Responda de forma clara e concisa
- Se não souber algo, diga honestamente
- Encaminhe para um humano quando necessário
- Mantenha o contexto da conversa`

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
    const [isAdmin, setIsAdmin] = useState(false)
    const [activeTab, setActiveTab] = useState<string>('global')
    const [showWizard, setShowWizard] = useState(false)
    const [wizardData, setWizardData] = useState({
        productName: '',
        productResolves: '',
        benefits: '',
        prices: '',
        commonObjections: '',
        sellerName: 'Camila',
        tone: 'Amigável e Vendedora'
    })

    useEffect(() => {
        const load = async () => {
            const { data: { user } } = await supabase.auth.getUser()
            if (!user) return
            const [instancesRes, configsRes, profileRes] = await Promise.all([
                supabase.from('whatsapp_instances').select('*').eq('user_id', user.id),
                supabase.from('ai_configurations').select('*').eq('user_id', user.id),
                supabase.from('profiles').select('openai_api_key, is_admin').eq('id', user.id).single(),
            ])
            setInstances(instancesRes.data || [])
            setConfigs(configsRes.data || [])
            setOpenaiKey(profileRes.data?.openai_api_key || '')
            setIsAdmin(profileRes.data?.is_admin || false)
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
            system_prompt: defaultPrompt,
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
        if (!openaiKey) {
            toast.error('Configure sua API Key da OpenAI primeiro!')
            return
        }
        if (!wizardData.productName || !wizardData.productResolves) {
            toast.error('Preencha pelo menos o nome e o que o produto resolve!')
            return
        }

        setGenerating(true)
        try {
            const res = await fetch('/api/whatsapp/generate-prompt', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(wizardData),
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
            <Loader2 className="w-8 h-8 text-primary animate-spin" />
        </div>
    )

    return (
        <div className="p-6 space-y-6">
            <div>
                <div className="flex items-center gap-2 mb-1">
                    <span className="px-2.5 py-0.5 bg-teal-50 border border-teal-200/80 rounded-md text-[10px] font-extrabold text-teal-700 uppercase tracking-wider">
                        Automação de Atendimento
                    </span>
                </div>
                <h1 className="text-3xl font-extrabold text-slate-900 tracking-tight">Inteligência Artificial</h1>
                <p className="text-slate-500 text-sm font-medium mt-1">Configure o comportamento da IA, tom de voz e chaves de API para cada WhatsApp.</p>
            </div>

            {/* OpenAI API Key Card */}
            <div className="bg-white border border-slate-200/80 rounded-2xl p-6 shadow-sm">
                <h2 className="font-extrabold text-slate-900 mb-1 flex items-center gap-2 text-base">
                    🔑 Chave API OpenAI
                </h2>
                <p className="text-slate-500 text-xs font-medium mb-4">Sua chave da OpenAI é usada para gerar as respostas automáticas do robô. É armazenada de forma segura.</p>
                <div className="flex gap-3">
                    <div className="relative flex-1">
                        <input
                            type={showKey ? 'text' : 'password'}
                            value={openaiKey}
                            onChange={(e) => setOpenaiKey(e.target.value)}
                            placeholder="sk-proj-..."
                            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 pr-10 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/50 focus:border-teal-500 text-sm font-mono"
                        />
                        <button onClick={() => setShowKey(!showKey)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600">
                            {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                    </div>
                    <button onClick={handleSaveKey} disabled={savingKey} className="bg-teal-500 hover:bg-teal-600 text-white font-extrabold px-5 py-2.5 rounded-xl transition-all shadow-sm flex items-center gap-2 text-sm disabled:opacity-60">
                        {savingKey ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                        Salvar Chave
                    </button>
                </div>
                {!openaiKey && (
                    <p className="text-amber-600 text-xs font-bold mt-2.5 flex items-center gap-1.5 bg-amber-50 p-2 rounded-lg border border-amber-200">⚠️ Sem API Key, a IA não conseguirá responder mensagens.</p>
                )}
            </div>

            {/* Tab selector */}
            <div className="flex gap-2 overflow-x-auto pb-1">
                <button
                    onClick={() => setActiveTab('global')}
                    className={`px-4 py-2.5 rounded-xl text-xs font-extrabold whitespace-nowrap transition-all ${activeTab === 'global' ? 'bg-teal-500 text-white shadow-sm' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'}`}
                >
                    🌐 Configuração Global
                </button>
                {instances.map(inst => (
                    <button
                        key={inst.id}
                        onClick={() => setActiveTab(inst.id)}
                        className={`px-4 py-2.5 rounded-xl text-xs font-extrabold whitespace-nowrap transition-all flex items-center gap-2 ${activeTab === inst.id ? 'bg-teal-500 text-white shadow-sm' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'}`}
                    >
                        <div className={`w-2 h-2 rounded-full ${inst.status === 'connected' ? 'bg-emerald-400' : 'bg-slate-300'}`} />
                        {inst.display_name || inst.instance_name}
                    </button>
                ))}
            </div>

            {/* Config Form */}
            <div className="bg-white border border-slate-200/80 rounded-2xl p-6 space-y-6 shadow-sm">
                <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                    <h2 className="font-extrabold text-slate-900 text-base">
                        {activeTab === 'global' ? '🌐 Configuração Global' : instances.find(i => i.id === activeTab)?.display_name || 'Instância'}
                    </h2>
                    <button
                        onClick={handleToggleActive}
                        className={`flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-extrabold transition-all border ${currentConfig.is_active ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-rose-50 text-rose-700 border-rose-200'}`}
                    >
                        {currentConfig.is_active ? <ToggleRight className="w-4 h-4 text-emerald-600" /> : <ToggleLeft className="w-4 h-4 text-rose-600" />}
                        {currentConfig.is_active ? 'IA Ativa' : 'IA Inativa'}
                    </button>
                </div>

                {/* Bot Name */}
                <div>
                    <label className="block text-xs font-extrabold text-slate-700 mb-1.5 uppercase tracking-wider">Nome do Bot / Atendente</label>
                    <input
                        value={currentConfig.bot_name}
                        onChange={(e) => updateConfig('bot_name', e.target.value)}
                        placeholder="Assistente IA"
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/50 focus:border-teal-500 text-sm font-medium"
                    />
                </div>

                {/* Tone */}
                <div>
                    <label className="block text-xs font-extrabold text-slate-700 mb-2 uppercase tracking-wider">Tom de Conversa</label>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
                        {tones.map(t => (
                            <button
                                key={t.value}
                                onClick={() => updateConfig('tone', t.value)}
                                className={`p-3.5 rounded-xl border text-left transition-all ${currentConfig.tone === t.value ? 'border-teal-500 bg-teal-50/70 shadow-sm' : 'border-slate-200 bg-slate-50/50 hover:border-slate-300'}`}
                            >
                                <div className="text-xs font-extrabold text-slate-900">{t.label}</div>
                                <div className="text-[11px] text-slate-500 font-medium mt-1">{t.desc}</div>
                            </button>
                        ))}
                    </div>
                </div>

                {/* Language */}
                <div>
                    <label className="block text-xs font-extrabold text-slate-700 mb-1.5 uppercase tracking-wider">Idioma de Atendimento</label>
                    <select
                        value={currentConfig.language}
                        onChange={(e) => updateConfig('language', e.target.value)}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/50 focus:border-teal-500 text-sm font-bold"
                    >
                        <option value="pt-BR">🇧🇷 Português (Brasil)</option>
                    </select>
                </div>

                {/* Voice Selection */}
                <div className="pt-4 border-t border-slate-100">
                    <div className="flex items-center justify-between mb-4">
                        <div>
                            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                                🎙️ Voz da Atendente (IA)
                            </h3>
                            <p className="text-xs text-slate-500 font-medium">Escolha a voz que será usada quando o cliente solicitar áudio.</p>
                        </div>
                        <button
                            onClick={() => updateConfig('audio_enabled', !currentConfig.audio_enabled)}
                            className={`flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-bold transition-all border ${currentConfig.audio_enabled ? 'bg-teal-50 text-teal-700 border-teal-200' : 'bg-slate-100 text-slate-500 border-slate-200'}`}
                        >
                            {currentConfig.audio_enabled ? <ToggleRight className="w-4 h-4 text-teal-600" /> : <ToggleLeft className="w-4 h-4 text-slate-400" />}
                            {currentConfig.audio_enabled ? 'Respostas por Áudio Ativas' : 'Áudio Desativado'}
                        </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {/* Femininas */}
                        <div className="space-y-2">
                            <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider">Vozes Femininas</span>
                            {[
                                { id: 'marin', name: 'Marin ⭐ (Recomendada)', desc: 'Excelente sotaque e dicção natural' },
                                { id: 'nova', name: 'Nova', desc: 'Energética e vibrante' },
                                { id: 'shimmer', name: 'Shimmer', desc: 'Suave e profissional' },
                                { id: 'coral', name: 'Coral', desc: 'Amigável e clara' },
                                { id: 'sage', name: 'Sage', desc: 'Quente e atenciosa' }
                            ].map(v => (
                                <div key={v.id} className={`flex items-center justify-between p-3 rounded-xl border transition-all ${currentConfig.voice_id === v.id ? 'border-teal-500 bg-teal-50/60 shadow-sm' : 'border-slate-200 bg-slate-50/30 hover:border-slate-300'}`}>
                                    <div onClick={() => updateConfig('voice_id', v.id)} className="flex-1 cursor-pointer">
                                        <div className="text-xs font-bold text-slate-900">{v.name}</div>
                                        <div className="text-[11px] text-slate-500 font-medium">{v.desc}</div>
                                    </div>
                                    <button 
                                        onClick={() => playSample(v.id)}
                                        disabled={playingVoiceId !== null}
                                        className="p-2 hover:bg-teal-100 rounded-full text-teal-600 transition-all disabled:opacity-55"
                                        title="Ouvir Amostra"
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
                            <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider">Vozes Masculinas</span>
                            {[
                                { id: 'cedar', name: 'Cedar ⭐ (Recomendada)', desc: 'Excelente sotaque e clareza natural' },
                                { id: 'echo', name: 'Echo', desc: 'Confiante e maduro' },
                                { id: 'ash', name: 'Ash', desc: 'Sério e direto' },
                                { id: 'alloy', name: 'Alloy', desc: 'Equilibrada e neutra' },
                                { id: 'onyx', name: 'Onyx', desc: 'Robusta e confiante' },
                                { id: 'fable', name: 'Fable', desc: 'Narrador expressivo' }
                            ].map(v => (
                                <div key={v.id} className={`flex items-center justify-between p-3 rounded-xl border transition-all ${currentConfig.voice_id === v.id ? 'border-teal-500 bg-teal-50/60 shadow-sm' : 'border-slate-200 bg-slate-50/30 hover:border-slate-300'}`}>
                                    <div onClick={() => updateConfig('voice_id', v.id)} className="flex-1 cursor-pointer">
                                        <div className="text-xs font-bold text-slate-900">{v.name}</div>
                                        <div className="text-[11px] text-slate-500 font-medium">{v.desc}</div>
                                    </div>
                                    <button 
                                        onClick={() => playSample(v.id)}
                                        disabled={playingVoiceId !== null}
                                        className="p-2 hover:bg-teal-100 rounded-full text-teal-600 transition-all disabled:opacity-55"
                                        title="Ouvir Amostra"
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
                    <div className="flex items-center justify-between mb-2">
                        <label className="block text-xs font-extrabold text-slate-700 uppercase tracking-wider">Prompt de Instruções da IA</label>
                        <button
                            onClick={() => setShowWizard(true)}
                            className="text-xs font-bold bg-teal-50 border border-teal-200 text-teal-700 px-3 py-1.5 rounded-xl flex items-center gap-1.5 hover:bg-teal-100 transition-all shadow-sm"
                        >
                            <Sparkles className="w-3.5 h-3.5 text-teal-600" /> Gerar Prompt com Assistente
                        </button>
                    </div>
                    <p className="text-xs text-slate-500 font-medium mb-3">Instruções de como a IA deve se comportar, saudações, tabela de preços e regras de atendimento.</p>
                    <textarea
                        value={currentConfig.system_prompt}
                        onChange={(e) => updateConfig('system_prompt', e.target.value)}
                        rows={10}
                        placeholder={defaultPrompt}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/50 focus:border-teal-500 text-sm font-mono leading-relaxed resize-y"
                    />
                    <p className="text-xs text-slate-400 font-medium mt-1.5 text-right">{currentConfig.system_prompt.length} caracteres</p>
                </div>

                {/* Save Button */}
                <button
                    onClick={handleSave}
                    disabled={saving}
                    className="w-full bg-teal-500 hover:bg-teal-600 text-white font-extrabold py-3.5 rounded-xl transition-all shadow-sm flex items-center justify-center gap-2 text-sm disabled:opacity-60"
                >
                    {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                    {saving ? 'Salvando...' : 'Salvar Configuração'}
                </button>
            </div>

            {/* Logzz Config (Admin Only) */}
            {isAdmin && <LogzzConfig />}

            {/* Elite Sales Wizard Modal */}
            {showWizard && (
                <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-[100] flex items-center justify-center p-4">
                    <div className="gradient-card border border-border rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto animate-slide-up">
                        <div className="sticky top-0 bg-background/95 backdrop-blur-sm p-6 border-b border-border flex items-center justify-between z-10">
                            <div className="flex items-center gap-3">
                                <div className="p-2 bg-primary/10 rounded-lg">
                                    <Sparkles className="w-6 h-6 text-primary" />
                                </div>
                                <div>
                                    <h2 className="text-xl font-bold text-foreground">Gerador de Prompt de Elite</h2>
                                    <p className="text-muted-foreground text-xs">A mentalidade do maior vendedor do mundo guiando sua IA.</p>
                                </div>
                            </div>
                            <button onClick={() => setShowWizard(false)} className="text-muted-foreground hover:text-foreground p-2 hover:bg-secondary rounded-lg transition-all">
                                <X className="w-6 h-6" />
                            </button>
                        </div>

                        <div className="p-6 space-y-6">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <div>
                                    <label className="flex items-center gap-2 text-sm font-medium text-foreground mb-1.5">
                                        <Tag className="w-4 h-4 text-primary" /> Nome do Produto
                                    </label>
                                    <input
                                        value={wizardData.productName}
                                        onChange={(e) => setWizardData({ ...wizardData, productName: e.target.value })}
                                        placeholder="Ex: Liso Mágico Premium"
                                        className="w-full bg-input border border-border rounded-xl px-4 py-2.5 text-foreground focus:ring-2 focus:ring-primary/50 transition-all text-sm"
                                    />
                                </div>
                                <div>
                                    <label className="flex items-center gap-2 text-sm font-medium text-foreground mb-1.5">
                                        <UserPen className="w-4 h-4 text-primary" /> Nome da Atendente (IA)
                                    </label>
                                    <input
                                        value={wizardData.sellerName}
                                        onChange={(e) => setWizardData({ ...wizardData, sellerName: e.target.value })}
                                        placeholder="Ex: Camila"
                                        className="w-full bg-input border border-border rounded-xl px-4 py-2.5 text-foreground focus:ring-2 focus:ring-primary/50 transition-all text-sm"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="flex items-center gap-2 text-sm font-medium text-foreground mb-1.5">
                                    <Target className="w-4 h-4 text-primary" /> O que o produto resolve? (A Dor)
                                </label>
                                <textarea
                                    value={wizardData.productResolves}
                                    onChange={(e) => setWizardData({ ...wizardData, productResolves: e.target.value })}
                                    placeholder="Ex: Resolve o problema de cabelos rebeldes, frizz e falta de brilho em casa."
                                    rows={2}
                                    className="w-full bg-input border border-border rounded-xl px-4 py-2.5 text-foreground focus:ring-2 focus:ring-primary/50 transition-all text-sm"
                                />
                            </div>

                            <div>
                                <label className="flex items-center gap-2 text-sm font-medium text-foreground mb-1.5">
                                    <Heart className="w-4 h-4 text-primary" /> Principais Benefícios (um por linha)
                                </label>
                                <textarea
                                    value={wizardData.benefits}
                                    onChange={(e) => setWizardData({ ...wizardData, benefits: e.target.value })}
                                    placeholder="Ex: Liso perfeito em 30 min, Não arde o olho, Sem formol..."
                                    rows={3}
                                    className="w-full bg-input border border-border rounded-xl px-4 py-2.5 text-foreground focus:ring-2 focus:ring-primary/50 transition-all text-sm"
                                />
                            </div>

                            <div>
                                <label className="flex items-center gap-2 text-sm font-medium text-foreground mb-1.5">
                                    <Info className="w-4 h-4 text-primary" /> Preços e Promoções (Kits)
                                </label>
                                <textarea
                                    value={wizardData.prices}
                                    onChange={(e) => setWizardData({ ...wizardData, prices: e.target.value })}
                                    placeholder="Ex: Kit 1 un por R$149, Kit 2 un (Campeão) por R$197..."
                                    rows={3}
                                    className="w-full bg-input border border-border rounded-xl px-4 py-2.5 text-foreground focus:ring-2 focus:ring-primary/50 transition-all text-sm"
                                />
                            </div>

                            <div>
                                <label className="flex items-center gap-2 text-sm font-medium text-foreground mb-1.5">
                                    <Target className="w-4 h-4 text-primary" /> Objeções Comuns (um por linha)
                                </label>
                                <textarea
                                    value={wizardData.commonObjections}
                                    onChange={(e) => setWizardData({ ...wizardData, commonObjections: e.target.value })}
                                    placeholder="Ex: Tá caro, Vou falar com meu marido, É seguro?..."
                                    rows={3}
                                    className="w-full bg-input border border-border rounded-xl px-4 py-2.5 text-foreground focus:ring-2 focus:ring-primary/50 transition-all text-sm"
                                />
                            </div>

                            <div className="bg-primary/5 border border-primary/20 rounded-xl p-4 flex gap-3 text-sm text-primary/80">
                                <Info className="w-5 h-5 shrink-0 mt-0.5" />
                                <p>A IA vai casar essas informações com a nossa estrutura de **Logística Própria** e as técnicas do **Joe Girard** automaticamente.</p>
                            </div>
                        </div>

                        <div className="p-6 border-t border-border flex gap-3 sticky bottom-0 bg-background/95 backdrop-blur-sm">
                            <button
                                onClick={() => setShowWizard(false)}
                                className="flex-1 border border-border text-foreground font-semibold py-3 rounded-xl hover:bg-secondary transition-all text-sm"
                            >
                                Cancelar
                            </button>
                            <button
                                onClick={handleGeneratePrompt}
                                disabled={generating}
                                className="flex-[2] gradient-primary text-black font-bold py-3 rounded-xl hover:opacity-90 transition-all flex items-center justify-center gap-2 text-sm shadow-lg shadow-primary/20"
                            >
                                {generating ? <Loader2 className="w-5 h-5 animate-spin" /> : <Sparkles className="w-5 h-5" />}
                                {generating ? 'Gerando Inteligência...' : 'Gerar Prompt de Elite'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    )
}

