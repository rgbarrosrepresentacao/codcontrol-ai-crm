'use client'
import { useState, useEffect } from 'react'
import { supabase } from '@/lib/supabase'
import { toast } from 'sonner'
import {
    BookOpen, Plus, Trash2, Loader2, Upload, Image as ImageIcon,
    Video, FileText, Info, X, CheckCircle2, Megaphone, Smartphone
} from 'lucide-react'
import { PageShell, PageHeader, EmptyState, cardClass, buttonClass } from '@/components/ui/page'
import { validateMediaFile, friendlyMediaError, sanitizeStoragePath, type MediaCategory } from '@/lib/media-validator'

interface KnowledgeItem {
    id: string
    name: string
    description: string
    media_url: string
    media_type: 'image' | 'video' | 'document'
    created_at: string
    campaign_id?: string | null
    instance_id?: string | null
    campaigns?: { name: string } | null
    whatsapp_instances?: { display_name: string, instance_name: string } | null
}

interface Instance {
    id: string
    display_name: string | null
    instance_name: string
    status: string
}

const MEDIA_TYPE_CONFIG = {
    image:    { label: 'Imagem',    icon: ImageIcon,  color: 'text-orange-600',  bg: 'bg-orange-50',  border: 'border-orange-200',  accept: 'image/*' },
    video:    { label: 'Vídeo',     icon: Video,      color: 'text-violet-600',  bg: 'bg-violet-50',  border: 'border-violet-200',  accept: 'video/*' },
    document: { label: 'Documento', icon: FileText,   color: 'text-sky-600',    bg: 'bg-sky-50',    border: 'border-sky-200',    accept: '.pdf,.doc,.docx' },
}

export default function ConhecimentoPage() {
    const [items, setItems] = useState<KnowledgeItem[]>([])
    const [loading, setLoading] = useState(true)
    const [showForm, setShowForm] = useState(false)
    const [uploading, setUploading] = useState(false)
    const [saving, setSaving] = useState(false)

    const [form, setForm] = useState({
        name: '',
        description: '',
        media_url: '',
        media_type: 'image' as 'image' | 'video' | 'document',
        campaign_id: null as string | null,
        instance_id: null as string | null,
    })
    const [campaigns, setCampaigns] = useState<{id: string, name: string, instance_id: string}[]>([])
    const [instances, setInstances] = useState<Instance[]>([])
    const [isPro, setIsPro] = useState(false)

    useEffect(() => { 
        loadInitialData() 
    }, [])

    async function loadInitialData() {
        setLoading(true)
        const { data: { user } } = await supabase.auth.getUser()
        if (!user) return

        // Load profile/plan
        const { data: profile } = await supabase
            .from('profiles')
            .select('*, plans(name)')
            .eq('id', user.id)
            .single()
        
        const isUserPro = 
            profile?.is_admin === true || 
            profile?.plans?.name?.toLowerCase().includes('pro') || 
            profile?.plans?.name?.toLowerCase().includes('profissional') ||
            profile?.plans?.name?.toLowerCase().includes('agência') ||
            profile?.plans?.name?.toLowerCase().includes('agency');
        
        console.log('Knowledge Base Debug:', { 
            profileId: profile?.id, 
            planName: profile?.plans?.name, 
            isAdmin: profile?.is_admin,
            isPro: isUserPro 
        });

        setIsPro(isUserPro)

        // Load instances
        const { data: insts } = await supabase
            .from('whatsapp_instances')
            .select('*')
            .eq('user_id', user.id)
        
        if (insts) setInstances(insts)

        await Promise.all([
            loadItems(user.id),
            loadCampaigns()
        ])
        setLoading(false)
    }

    async function loadCampaigns() {
        const { data } = await supabase.from('campaigns').select('id, name, instance_id').eq('is_active', true)
        if (data) setCampaigns(data)
    }

    async function loadItems(userId: string) {
        const { data } = await supabase
            .from('ai_knowledge')
            .select('*, campaigns(name), whatsapp_instances(display_name, instance_name)')
            .eq('user_id', userId)
            .order('created_at', { ascending: false })
            
        if (data) setItems(data)
    }

    async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
        const file = e.target.files?.[0]
        if (!file) return

        setUploading(true)
        const toastId = toast.loading('Validando arquivo...')

        try {
            const { data: { user } } = await supabase.auth.getUser()
            if (!user) throw new Error('Não autenticado')

            // ── Validação de mídia (MIME, tamanho, magic bytes) ──
            const expectedCategory = form.media_type as MediaCategory
            const validation = await validateMediaFile(file, expectedCategory, `knowledge/${user.id}`)

            if (!validation.valid) {
                toast.error(friendlyMediaError(validation), { id: toastId })
                return
            }

            toast.loading('Fazendo upload da mídia...', { id: toastId })

            // ── Path sanitizado: nunca usa o nome original do arquivo ──
            const safePath = sanitizeStoragePath(file.name || 'upload', validation.mimeType, `${user.id}/knowledge`)

            const { error: uploadErr } = await supabase.storage
                .from('funnel-assets')
                .upload(safePath, file, { contentType: validation.mimeType })

            if (uploadErr) throw uploadErr

            const { data: { publicUrl } } = supabase.storage
                .from('funnel-assets')
                .getPublicUrl(safePath)

            setForm(prev => ({ ...prev, media_url: publicUrl }))
            toast.success('Upload concluído! ✅', { id: toastId })
        } catch (err: any) {
            toast.error('Erro no upload: ' + err.message, { id: toastId })
        } finally {
            setUploading(false)
        }
    }

    async function handleSave() {
        if (!form.name.trim()) return toast.error('Dê um nome para esta mídia.')
        if (!form.description.trim()) return toast.error('Preencha a descrição para a IA saber quando enviar.')
        if (!form.media_url.trim()) return toast.error('Faça o upload de um arquivo ou cole o link.')

        setSaving(true)
        try {
            const { data: { user } } = await supabase.auth.getUser()
            if (!user) throw new Error('Não autenticado')

            const { data, error } = await supabase
                .from('ai_knowledge')
                .insert({ ...form, user_id: user.id })
                .select()
                .single()

            if (error) throw error
            setItems(prev => [data, ...prev])
            setForm({ name: '', description: '', media_url: '', media_type: 'image', campaign_id: null, instance_id: null })
            setShowForm(false)
            toast.success('Mídia adicionada ao conhecimento da IA! 🧠')
        } catch (err: any) {
            toast.error('Erro ao salvar: ' + err.message)
        } finally {
            setSaving(false)
        }
    }

    async function handleDelete(id: string) {
        if (!confirm('Remover esta mídia do conhecimento da IA?')) return
        
        const { data: { user } } = await supabase.auth.getUser()
        if (!user) return

        const { error } = await supabase
            .from('ai_knowledge')
            .delete()
            .eq('id', id)
            .eq('user_id', user.id)

        if (error) return toast.error('Erro ao remover.')
        setItems(prev => prev.filter(i => i.id !== id))
        toast.success('Mídia removida.')
    }

    function resetForm() {
        setForm({ name: '', description: '', media_url: '', media_type: 'image', campaign_id: null, instance_id: null })
        setShowForm(false)
    }

    if (loading) return (
        <div className="p-8 flex items-center justify-center h-64">
            <Loader2 className="w-6 h-6 text-emerald-600 animate-spin" />
        </div>
    )

    return (
        <PageShell>
            <PageHeader
                title="Conhecimento"
                description="Fotos, vídeos e documentos que a sua atendente IA pode mandar sozinha quando o cliente precisar."
                actions={
                    <button onClick={() => setShowForm(true)} className={buttonClass.primary}>
                        <Plus className="w-4 h-4" />Nova mídia
                    </button>
                }
            />

            {/* Info Banner */}
            <div className="bg-emerald-50 rounded-xl p-4 flex gap-3 text-sm text-emerald-900">
                <Info className="w-[18px] h-[18px] shrink-0 mt-0.5 text-emerald-600" />
                <p>
                    <strong>Como funciona:</strong> Cada mídia tem uma descrição que ensina a IA <em>quando</em> enviá-la.
                    Exemplo: <em>"Envie quando o cliente pedir para ver o produto ou quiser entender como funciona."</em>{' '}
                    A IA decide sozinha o momento certo, sem atrapalhar a conversa.
                </p>
            </div>

            {/* Add Form Modal */}
            {showForm && (
                <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-[130] flex items-center justify-center p-4">
                    <div className="bg-white border border-slate-200 rounded-xl shadow-xl w-full max-w-xl max-h-[90vh] overflow-y-auto animate-slide-up">
                        {/* Modal Header */}
                        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
                            <h2 className="text-base font-semibold text-slate-900">Adicionar mídia</h2>
                            <button onClick={resetForm} className="text-slate-500 hover:text-slate-900 p-1 hover:bg-slate-100 rounded-lg transition-all">
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        <div className="p-5 space-y-5">
                            {/* Tipo de mídia */}
                            <div>
                                <label className="block text-[13px] font-medium text-slate-700 mb-2">Tipo de mídia</label>
                                <div className="grid grid-cols-3 gap-2">
                                    {(Object.entries(MEDIA_TYPE_CONFIG) as [string, typeof MEDIA_TYPE_CONFIG.image][]).map(([type, cfg]) => {
                                        const Icon = cfg.icon
                                        const isSelected = form.media_type === type
                                        return (
                                            <button
                                                key={type}
                                                onClick={() => setForm(prev => ({ ...prev, media_type: type as any, media_url: '' }))}
                                                className={`p-3 rounded-lg border text-left transition-all flex items-center gap-2 ${isSelected ? `${cfg.bg} ${cfg.border} border` : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50'}`}
                                            >
                                                <Icon className={`w-4 h-4 ${isSelected ? cfg.color : 'text-slate-500'}`} />
                                                <span className={`text-sm font-medium ${isSelected ? cfg.color : 'text-slate-500'}`}>{cfg.label}</span>
                                            </button>
                                        )
                                    })}
                                </div>
                            </div>

                            {/* Nome */}
                            <div>
                                <label className="block text-[13px] font-medium text-slate-700 mb-1.5">
                                    Nome da mídia <span className="text-slate-500 font-normal">(só você vê)</span>
                                </label>
                                <input
                                    value={form.name}
                                    onChange={e => setForm(prev => ({ ...prev, name: e.target.value }))}
                                    placeholder="Ex: Foto Kit Bronze | Vídeo de Depoimento"
                                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 h-10 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 focus:bg-white transition-all text-sm"
                                />
                            </div>

                            {/* Descrição para a IA */}
                            <div>
                                <label className="block text-[13px] font-medium text-slate-700 mb-1.5">
                                    Quando a IA deve enviar? <span className="text-rose-600">*</span>
                                </label>
                                <p className="text-xs text-slate-500 mb-2">
                                    Seja específico. Isso é o que a IA vai ler para decidir quando enviar.
                                </p>
                                <textarea
                                    value={form.description}
                                    onChange={e => setForm(prev => ({ ...prev, description: e.target.value }))}
                                    rows={3}
                                    placeholder='Ex: "Envie quando o cliente pedir para ver o produto, quiser ver uma foto ou perguntar como é."'
                                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2.5 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 focus:bg-white transition-all text-sm resize-none"
                                />
                            </div>

                            {/* Seleção de Instância (PRO) */}
                            {isPro && (
                                <div className="animate-in fade-in slide-in-from-top-2 duration-300">
                                    <label className="block text-[13px] font-medium text-slate-700 mb-1.5 flex items-center gap-1.5">
                                        <Smartphone className="w-4 h-4 text-emerald-600" />
                                        Vincular a qual WhatsApp? <span className="text-rose-600">*</span>
                                    </label>
                                    <select
                                        value={form.instance_id || ''}
                                        onChange={e => {
                                            const instId = e.target.value || null
                                            setForm(prev => ({ 
                                                ...prev, 
                                                instance_id: instId,
                                                campaign_id: null // Reset campaign if instance changes
                                            }))
                                        }}
                                        className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 h-10 text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 focus:bg-white transition-all text-sm"
                                    >
                                        <option value="">Selecione um WhatsApp...</option>
                                        {instances.map(i => (
                                            <option key={i.id} value={i.id}>{i.display_name || i.instance_name} ({i.status})</option>
                                        ))}
                                    </select>
                                    <p className="text-xs text-slate-500 mt-1">
                                        Como você está no Plano Profissional, precisa dizer qual número deve usar esta mídia.
                                    </p>
                                </div>
                            )}

                            {/* Seleção de Campanha/Produto */}
                            <div>
                                <label className="block text-[13px] font-medium text-slate-700 mb-1.5">
                                    Ligar a um produto?
                                </label>
                                <select
                                    value={form.campaign_id || ''}
                                    onChange={e => setForm(prev => ({ ...prev, campaign_id: e.target.value || null }))}
                                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 h-10 text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 focus:bg-white transition-all text-sm"
                                >
                                    <option value="">Não (vale para todos)</option>
                                    {campaigns
                                        .filter(c => !form.instance_id || c.instance_id === form.instance_id)
                                        .map(c => (
                                            <option key={c.id} value={c.id}>{c.name}</option>
                                        ))
                                    }
                                </select>
                                <p className="text-xs text-slate-500 mt-1">
                                    Se vinculado, a IA só enviará esta mídia para clientes interessados neste produto.
                                </p>
                            </div>

                            {/* Upload / URL */}
                            <div>
                                <label className="block text-[13px] font-medium text-slate-700 mb-1.5">Arquivo</label>
                                <div className="flex gap-2">
                                    <input
                                        type="text"
                                        value={form.media_url}
                                        onChange={e => setForm(prev => ({ ...prev, media_url: e.target.value }))}
                                        placeholder="Cole o link da mídia ou faça upload →"
                                        className="flex-1 bg-slate-50 border border-slate-200 rounded-lg px-3 h-10 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 text-sm"
                                    />
                                    <label className={`flex items-center justify-center w-10 h-10 rounded-lg border transition-all cursor-pointer flex-shrink-0 ${uploading ? 'bg-slate-50 border-slate-200 cursor-wait' : 'bg-white border-slate-200 hover:border-emerald-300 hover:bg-slate-50'}`}>
                                        {uploading ? <Loader2 className="w-4 h-4 animate-spin text-slate-500" /> : <Upload className="w-4 h-4 text-slate-500" />}
                                        <input
                                            type="file"
                                            className="hidden"
                                            accept={MEDIA_TYPE_CONFIG[form.media_type].accept}
                                            onChange={handleFileUpload}
                                            disabled={uploading}
                                        />
                                    </label>
                                </div>
                                {form.media_url && (
                                    <p className="text-xs text-emerald-700 mt-2 flex items-center gap-1">
                                        <CheckCircle2 className="w-3.5 h-3.5" /> Arquivo pronto para salvar
                                    </p>
                                )}
                            </div>
                        </div>

                        {/* Modal Footer */}
                        <div className="flex gap-2 px-5 py-4 border-t border-slate-100">
                            <button onClick={resetForm} className={`${buttonClass.secondary} flex-1 h-10`}>
                                Cancelar
                            </button>
                            <button
                                onClick={handleSave}
                                disabled={saving || uploading}
                                className={`${buttonClass.primary} flex-[2] h-10`}
                            >
                                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <BookOpen className="w-4 h-4" />}
                                {saving ? 'Salvando...' : 'Adicionar mídia'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Empty State */}
            {items.length === 0 && (
                <EmptyState icon={<BookOpen className="w-[22px] h-[22px]" />} title="Nenhuma mídia cadastrada ainda">
                    Adicione fotos do produto, vídeos de depoimentos ou documentos para a IA mandar na hora certa. Use o botão Nova mídia, lá em cima.
                </EmptyState>
            )}

            {/* Items Grid */}
            {items.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                    {items.map(item => {
                        const cfg = MEDIA_TYPE_CONFIG[item.media_type]
                        const Icon = cfg.icon
                        return (
                            <div key={item.id} className={`${cardClass} p-5 hover:border-emerald-300 transition-colors group flex flex-col gap-4`}>
                                {/* Card Header */}
                                <div className="flex items-start justify-between gap-2">
                                    <div className="flex items-center gap-3 min-w-0">
                                        <div className={`w-9 h-9 rounded-lg ${cfg.bg} ${cfg.border} border flex items-center justify-center shrink-0`}>
                                            <Icon className={`w-5 h-5 ${cfg.color}`} />
                                        </div>
                                        <div>
                                            <h3 className="font-medium text-slate-900 text-sm line-clamp-1">{item.name}</h3>
                                            <div className="flex items-center gap-1.5 mt-0.5">
                                                <span className={`text-xs font-medium ${cfg.color}`}>
                                                    {cfg.label}
                                                </span>
                                                {item.whatsapp_instances && (
                                                    <>
                                                        <span className="text-xs text-slate-400">•</span>
                                                        <span className="text-xs text-emerald-700 font-medium bg-emerald-50 px-1.5 rounded">
                                                            {item.whatsapp_instances.display_name || item.whatsapp_instances.instance_name}
                                                        </span>
                                                    </>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                    <button
                                        onClick={() => handleDelete(item.id)}
                                        title="Apagar" className="p-2 text-slate-400 hover:text-rose-600 transition-colors hover:bg-rose-50 rounded-lg shrink-0"
                                    >
                                        <Trash2 className="w-4 h-4" />
                                    </button>
                                </div>

                                {/* Description */}
                                <div className="bg-slate-50 rounded-lg p-3 flex-1">
                                    <p className="text-xs text-slate-500 mb-1">Quando a IA vai enviar</p>
                                    <p className="text-[13px] text-slate-700 leading-relaxed line-clamp-3">{item.description}</p>
                                </div>

                                {/* Preview Link */}
                                <a
                                    href={item.media_url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-xs font-medium text-emerald-700 hover:underline truncate block"
                                >
                                    Ver arquivo
                                </a>

                                {/* Footer info */}
                                {item.campaigns && (
                                    <div className="pt-3 border-t border-slate-100 flex items-center gap-2">
                                        <Megaphone className="w-3.5 h-3.5 text-emerald-600" />
                                        <span className="text-xs text-slate-500">
                                            Produto: <span className="text-slate-800 font-medium">{item.campaigns.name}</span>
                                        </span>
                                    </div>
                                )}
                            </div>
                        )
                    })}
                </div>
            )}
        </PageShell>
    )
}
