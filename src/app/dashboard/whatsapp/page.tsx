'use client'
import { useState, useEffect, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabase'
import { toast } from 'sonner'
import { Smartphone, Plus, QrCode, Trash2, RefreshCw, CheckCircle2, Loader2, Wifi, WifiOff, X } from 'lucide-react'
import { generateInstanceName, cn } from '@/lib/utils'
import Image from 'next/image'
import { PageShell, PageHeader, EmptyState, buttonClass } from '@/components/ui/page'

interface Instance {
    id: string
    instance_name: string
    display_name: string | null
    status: string
    phone_number: string | null
    webhook_configured: boolean
    messages_received: number
    messages_sent: number
    provider_type?: 'EVOLUTION' | 'META'
}

export default function WhatsAppPage() {
    const router = useRouter()
    const [instances, setInstances] = useState<Instance[]>([])
    const [loading, setLoading] = useState(true)
    const [creating, setCreating] = useState(false)
    const [displayName, setDisplayName] = useState('')
    const [showCreate, setShowCreate] = useState(false)
    const [qrModal, setQrModal] = useState<{ instance: string; qr: string } | null>(null)
    const [checkingStatus, setCheckingStatus] = useState<string | null>(null)
    const [connectionType, setConnectionType] = useState<'evolution' | 'meta'>('evolution')

    const fetchInstances = useCallback(async () => {
        const { data: { user } } = await supabase.auth.getUser()
        if (!user) return
        const { data } = await supabase.from('whatsapp_instances').select('*').eq('user_id', user.id).neq('provider_type', 'INSTAGRAM').order('created_at', { ascending: false })
        setInstances(data || [])
        setLoading(false)
    }, [])

    useEffect(() => { fetchInstances() }, [fetchInstances])

    const createInstance = async () => {
        if (connectionType === 'meta') {
            setShowCreate(false)
            router.push('/dashboard/admin/meta-api')
            return
        }

        if (!displayName.trim()) { toast.error('Digite um nome para a instância'); return }
        setCreating(true)
        try {
            const { data: { user } } = await supabase.auth.getUser()
            if (!user) return

            const res = await fetch('/api/whatsapp/create', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ displayName: displayName.trim() }),
            })
            const data = await res.json()
            if (!res.ok) throw new Error(data.error || 'Erro ao criar instância')

            toast.success('Instância criada! Escaneie o QR Code.')
            setShowCreate(false)
            setDisplayName('')

            // Meta Pixel: Track Custom Event
            if (typeof window !== 'undefined' && (window as any).fbq) {
                (window as any).fbq('trackCustom', 'WhatsApp_CreateInstance', { display_name: displayName.trim() })
            }

            await fetchInstances()

            if (data.qrCode) {
                setQrModal({ instance: data.instanceName, qr: data.qrCode })
            } else {
                // fetch qr code
                await showQrCode(data.instanceName)
            }
        } catch (error: any) {
            toast.error(error.message)
        } finally {
            setCreating(false)
        }
    }

    const showQrCode = async (instanceName: string) => {
        try {
            const res = await fetch(`/api/whatsapp/qrcode?instance=${instanceName}`)
            const data = await res.json()
            if (data.qrCode) {
                setQrModal({ instance: instanceName, qr: data.qrCode })
            } else {
                toast.warning('QR Code não disponível. Aguarde alguns segundos.')
            }
        } catch {
            toast.error('Erro ao buscar QR Code')
        }
    }

    const checkStatus = async (instanceName: string, instanceId: string) => {
        setCheckingStatus(instanceId)
        try {
            const res = await fetch(`/api/whatsapp/status?instance=${instanceName}`)
            const data = await res.json()
            const newStatus = data.status || 'disconnected'
            await supabase.from('whatsapp_instances').update({ status: newStatus, phone_number: data.phone || null }).eq('id', instanceId)
            await fetchInstances()
            if (newStatus === 'connected') {
                toast.success('WhatsApp conectado com sucesso!')

                // Meta Pixel: Track Custom Event
                if (typeof window !== 'undefined' && (window as any).fbq) {
                    (window as any).fbq('trackCustom', 'WhatsApp_ConnectSuccess', { instance: instanceName })
                }

                setQrModal(null)
            } else {
                toast.info(`Status: ${newStatus}`)
            }
        } catch {
            toast.error('Erro ao verificar status')
        } finally {
            setCheckingStatus(null)
        }
    }

    const deleteInstance = async (instanceName: string, instanceId: string) => {
        if (!confirm('Tem certeza que deseja remover esta instância? Todos os dados vinculados a ela serão apagados para liberar espaço no seu plano.')) return
        
        const loadingToast = toast.loading('Removendo instância e limpando dados...')
        
        try {
            // Agora a nossa API interna cuida de TUDO: Evolution e Banco de Dados (Supabase)
            const res = await fetch(`/api/whatsapp/delete?instance=${instanceName}`, { 
                method: 'DELETE' 
            })
            
            const data = await res.json()
            
            if (!res.ok) {
                throw new Error(data.error || 'Erro ao remover instância no servidor')
            }

            toast.success('Instância e dados removidos com sucesso!', { id: loadingToast })
            await fetchInstances() // Atualiza a lista para liberar a criação de nova instância
        } catch (err: any) {
            console.error('Erro ao deletar:', err)
            toast.error(`Falha ao remover: ${err.message}`, { id: loadingToast })
        }
    }

    const resyncWebhooks = async () => {
        const loadingToast = toast.loading('Ressincronizando webhook...')
        try {
            const res = await fetch('/api/whatsapp/resync-webhook', { method: 'POST' })
            const data = await res.json()
            if (!res.ok) throw new Error(data.error || 'Erro ao ressincronizar')
            const failed = (data.results || []).filter((r: any) => !r.ok)
            if (failed.length > 0) {
                toast.error(`Falha em ${failed.length} conexão(ões): ${failed.map((f: any) => f.instance).join(', ')}`, { id: loadingToast })
            } else {
                toast.success(data.secured ? 'Webhook ressincronizado com segredo de segurança.' : 'Webhook ressincronizado (segredo ainda não configurado no servidor).', { id: loadingToast })
            }
        } catch (err: any) {
            toast.error(`Falha: ${err.message}`, { id: loadingToast })
        }
    }

    const statusConfig: Record<string, { label: string; color: string; icon: React.ReactNode }> = {
        connected: { label: 'Conectado', color: 'text-emerald-400', icon: <Wifi className="w-4 h-4 text-emerald-400" /> },
        disconnected: { label: 'Desconectado', color: 'text-muted-foreground', icon: <WifiOff className="w-4 h-4 text-muted-foreground" /> },
        qr_code: { label: 'Aguardando QR', color: 'text-yellow-400', icon: <QrCode className="w-4 h-4 text-yellow-400" /> },
        connecting: { label: 'Conectando...', color: 'text-blue-400', icon: <Loader2 className="w-4 h-4 text-blue-400 animate-spin" /> }
    }

    return (
        <PageShell>
            <PageHeader
                title="WhatsApp"
                description="Seus números conectados: pelo QR Code do celular ou pela API Oficial da Meta."
                actions={<>
                    <button
                        onClick={resyncWebhooks}
                        title="Reaplica a configuração de recebimento de mensagens (com o segredo de segurança) nas suas conexões"
                        className={buttonClass.secondary}
                    >
                        <RefreshCw className="w-4 h-4" />
                        Reconfigurar recebimento
                    </button>
                    <button onClick={() => setShowCreate(true)} className={buttonClass.primary}>
                        <Plus className="w-4 h-4" />
                        Nova conexão
                    </button>
                </>}
            />

            {/* Modal Criar Instância */}
            {showCreate && (
                <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
                    <div className="bg-white border border-slate-200 rounded-xl p-6 w-full max-w-md shadow-xl animate-slide-up">
                        <div className="flex items-center justify-between mb-4">
                            <h2 className="text-lg font-semibold text-slate-900">Nova conexão WhatsApp</h2>
                            <button onClick={() => setShowCreate(false)} className="text-slate-400 hover:text-slate-600"><X className="w-5 h-5" /></button>
                        </div>

                        <div className="space-y-4">
                            {/* Seleção do Tipo de Conexão */}
                            <label className="block text-[13px] font-medium text-slate-700">Tipo de conexão</label>
                            <div className="grid grid-cols-2 gap-3">
                                <button
                                    onClick={() => setConnectionType('evolution')}
                                    className={cn(
                                        "flex flex-col items-center gap-2 p-3.5 rounded-xl border transition-all text-center",
                                        connectionType === 'evolution' 
                                            ? "bg-emerald-50 border-emerald-500 text-emerald-800 font-medium" 
                                            : "bg-slate-50 border-slate-200 text-slate-600 hover:border-slate-300"
                                    )}
                                >
                                    <QrCode className="w-5 h-5 text-emerald-600" />
                                    <div className="flex flex-col">
                                        <span className="text-xs font-medium">QR Code</span>
                                        <span className="text-[10px] text-slate-500">Conexão via Celular</span>
                                    </div>
                                </button>
                                <button
                                    onClick={() => setConnectionType('meta')}
                                    className={cn(
                                        "flex flex-col items-center gap-2 p-3.5 rounded-xl border transition-all text-center",
                                        connectionType === 'meta' 
                                            ? "bg-emerald-50 border-emerald-500 text-emerald-800 font-medium" 
                                            : "bg-slate-50 border-slate-200 text-slate-600 hover:border-slate-300"
                                    )}
                                >
                                    <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                                    <div className="flex flex-col">
                                        <span className="text-xs font-medium">API Oficial</span>
                                        <span className="text-[10px] text-slate-500">Meta Business</span>
                                    </div>
                                </button>
                            </div>

                            {connectionType === 'evolution' ? (
                                <div className="space-y-3">
                                    <label className="block text-[13px] font-medium text-slate-700">Nome da conexão</label>
                                    <input
                                        value={displayName}
                                        onChange={(e) => setDisplayName(e.target.value)}
                                        placeholder="Ex: Atendimento, Vendas..."
                                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 text-sm font-medium"
                                        onKeyDown={(e) => e.key === 'Enter' && createInstance()}
                                    />
                                    <div className="bg-emerald-50/60 border border-emerald-200/80 rounded-xl p-3 text-xs text-emerald-900">
                                        <p className="text-emerald-800 font-medium mb-1">Passo a passo:</p>
                                        <ol className="list-decimal list-inside space-y-0.5 text-emerald-700 font-medium">
                                            <li>Crie a conexão e espere o QR Code</li>
                                            <li>Escaneie com seu celular físico</li>
                                            <li>Pronto! IA ativa no seu número</li>
                                        </ol>
                                    </div>
                                </div>
                            ) : (
                                <div className="bg-emerald-50/60 border border-emerald-200/80 rounded-xl p-3 text-xs text-emerald-900">
                                    <p className="text-emerald-800 font-medium mb-1">Vantagens da API Oficial:</p>
                                    <ul className="list-disc list-inside space-y-0.5 text-emerald-700 font-medium">
                                        <li>Conexão 100% estável (sem queda)</li>
                                        <li>Permitido pela Meta (Oficial)</li>
                                        <li>Sem risco de banimento por conexão</li>
                                        <li>Suporte a múltiplos números</li>
                                    </ul>
                                </div>
                            )}

                            <div className="flex gap-3 pt-2">
                                <button onClick={() => setShowCreate(false)} className="flex-1 border border-slate-200 text-slate-700 font-medium h-10 rounded-lg hover:bg-slate-100 transition-colors text-sm">Cancelar</button>
                                <button 
                                    onClick={createInstance} 
                                    disabled={creating} 
                                    className={cn(
                                        "flex-1 font-semibold h-10 rounded-lg transition-all flex items-center justify-center gap-2 text-sm disabled:opacity-60 text-white",
                                        connectionType === 'meta' ? "bg-emerald-600 hover:bg-emerald-700" : "bg-emerald-600 hover:bg-emerald-700"
                                    )}
                                >
                                    {creating && <Loader2 className="w-4 h-4 animate-spin" />}
                                    {connectionType === 'meta' ? 'Ir para a configuração' : (creating ? 'Criando...' : 'Criar e conectar')}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* QR Modal */}
            {qrModal && (
                <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
                    <div className="bg-white border border-slate-200 rounded-xl p-6 w-full max-w-sm text-center shadow-xl animate-slide-up">
                        <div className="flex items-center justify-between mb-3">
                            <h2 className="text-lg font-semibold text-slate-900">Escaneie o QR Code</h2>
                            <button onClick={() => setQrModal(null)} className="text-slate-400 hover:text-slate-600"><X className="w-5 h-5" /></button>
                        </div>
                        <p className="text-slate-500 text-xs font-medium mb-4">Abra o WhatsApp → Aparelhos Conectados → Conectar Aparelho</p>
                        <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 inline-block mb-4">
                            {qrModal.qr.startsWith('data:image') ? (
                                <img src={qrModal.qr} alt="QR Code" className="w-56 h-56 rounded-lg" />
                            ) : (
                                <img src={`data:image/png;base64,${qrModal.qr}`} alt="QR Code" className="w-56 h-56 rounded-lg" />
                            )}
                        </div>
                        <div className="flex gap-3">
                            <button
                                onClick={() => showQrCode(qrModal.instance)}
                                className="flex-1 border border-slate-200 text-slate-700 font-medium h-10 rounded-lg hover:bg-slate-100 transition-colors text-sm flex items-center justify-center gap-1.5"
                            >
                                <RefreshCw className="w-4 h-4" />Atualizar QR
                            </button>
                            <button
                                onClick={async () => {
                                    const inst = instances.find(i => i.instance_name === qrModal.instance)
                                    if (inst) await checkStatus(qrModal.instance, inst.id)
                                }}
                                className="flex-1 bg-emerald-600 text-white font-semibold h-10 rounded-lg hover:bg-emerald-700 transition-all text-sm flex items-center justify-center gap-1.5"
                            >
                                <CheckCircle2 className="w-4 h-4" />Conectado!
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Instances List */}
            {loading ? (
                <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {[1, 2, 3].map(i => <div key={i} className="h-48 rounded-xl bg-slate-200/60 animate-pulse" />)}
                </div>
            ) : instances.length === 0 ? (
                <EmptyState icon={<Smartphone className="w-[22px] h-[22px]" />} title="Nenhum WhatsApp conectado">
                    Conecte seu WhatsApp no botão Nova conexão para a IA começar a atender.
                </EmptyState>
            ) : (
                <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {instances.map((inst) => {
                        const isMeta = inst.provider_type === 'META'
                        const s = isMeta 
                            ? { label: 'API Oficial', color: 'text-emerald-700 bg-emerald-50 border-emerald-200', icon: <CheckCircle2 className="w-4 h-4 text-emerald-600" /> }
                            : (statusConfig[inst.status] || statusConfig.disconnected)
                        
                        return (
                            <div key={inst.id} className="bg-white border border-slate-200 rounded-xl p-5 shadow-[0_1px_2px_rgba(16,24,40,0.04)] hover:border-emerald-300 transition-colors flex flex-col justify-between">
                                <div>
                                    {/* Header */}
                                    <div className="flex items-start justify-between mb-4">
                                        <div className="flex items-center gap-3">
                                            <div className={cn(
                                                "w-10 h-10 rounded-lg flex items-center justify-center font-semibold text-sm text-white shrink-0",
                                                isMeta ? "bg-emerald-600" : "bg-slate-700"
                                            )}>
                                                {(inst.display_name || inst.instance_name).slice(0, 2).toUpperCase()}
                                            </div>
                                            <div>
                                                <div className="font-semibold text-slate-900 text-sm">{inst.display_name || inst.instance_name}</div>
                                                <div className="text-xs text-slate-500 font-medium">{inst.phone_number || (isMeta ? 'WhatsApp Business' : 'Sem número')}</div>
                                            </div>
                                        </div>
                                        <div className={cn("px-2 py-0.5 rounded-md text-xs font-medium border flex items-center gap-1.5 shrink-0", inst.status === 'connected' || isMeta ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-600 border-slate-200')}>
                                            <div className={cn("w-2 h-2 rounded-full", inst.status === 'connected' || isMeta ? 'bg-emerald-500' : 'bg-slate-400')} />
                                            {isMeta ? 'API Oficial' : (inst.status === 'connected' ? 'Conectado' : 'Desconectado')}
                                        </div>
                                    </div>

                                    {/* Stats */}
                                    <div className="grid grid-cols-2 gap-2 mb-4">
                                        <div className="bg-slate-50 rounded-lg p-3 text-center">
                                            <div className="text-xl font-semibold text-slate-900">{inst.messages_received}</div>
                                            <div className="text-[11px] text-slate-500 font-medium">Recebidas</div>
                                        </div>
                                        <div className="bg-slate-50 rounded-lg p-3 text-center">
                                            <div className="text-xl font-semibold text-emerald-600">{inst.messages_sent}</div>
                                            <div className="text-[11px] text-slate-500 font-medium">Enviadas</div>
                                        </div>
                                    </div>

                                    {/* Webhook badge */}
                                    {!isMeta && (
                                        <div className="flex items-center gap-1.5 mb-4">
                                            <div className={cn("w-2 h-2 rounded-full", inst.webhook_configured ? 'bg-emerald-500' : 'bg-slate-300')} />
                                            <span className="text-xs text-slate-500 font-medium">{inst.webhook_configured ? 'Recebimento de mensagens configurado' : 'Recebimento de mensagens não configurado'}</span>
                                        </div>
                                    )}
                                    {isMeta && (
                                        <div className="flex items-center gap-1.5 mb-4">
                                            <div className="w-2 h-2 rounded-full bg-emerald-500" />
                                            <span className="text-xs text-emerald-700 font-medium">Conexão oficial da Meta</span>
                                        </div>
                                    )}
                                </div>

                                {/* Actions */}
                                <div className="flex gap-2 pt-2 border-t border-slate-100">
                                    {!isMeta && inst.status !== 'connected' && (
                                        <button
                                            onClick={() => showQrCode(inst.instance_name)}
                                            className="flex-1 bg-emerald-600 text-white font-semibold h-9 rounded-lg text-xs hover:bg-emerald-700 transition-all flex items-center justify-center gap-1.5"
                                        >
                                            <QrCode className="w-3.5 h-3.5" />QR Code
                                        </button>
                                    )}
                                    {isMeta ? (
                                        <button
                                            onClick={() => window.location.href = '/dashboard/admin/meta-api'}
                                            className="flex-1 border border-slate-200 text-slate-700 font-medium h-9 rounded-lg text-xs hover:bg-slate-100 transition-colors flex items-center justify-center gap-1.5"
                                        >
                                            <RefreshCw className="w-3.5 h-3.5" />
                                            Configurar
                                        </button>
                                    ) : (
                                        <button
                                            onClick={() => checkStatus(inst.instance_name, inst.id)}
                                            disabled={checkingStatus === inst.id}
                                            className="flex-1 border border-slate-200 text-slate-700 font-medium h-9 rounded-lg text-xs hover:bg-slate-100 transition-colors flex items-center justify-center gap-1.5 disabled:opacity-60"
                                        >
                                            {checkingStatus === inst.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                                            Status
                                        </button>
                                    )}
                                    <button
                                        onClick={() => deleteInstance(inst.instance_name, inst.id)}
                                        className="p-2 border border-slate-200 text-slate-400 hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50 rounded-xl transition-colors"
                                        title="Excluir conexão"
                                    >
                                        <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                </div>
                            </div>
                        )
                    })}
                </div>
            )}
        </PageShell>
    )
}
