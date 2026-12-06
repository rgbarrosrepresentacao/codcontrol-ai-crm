'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Bot, Copy, Check, Loader2, Plug, Trash2, AlertTriangle } from 'lucide-react'

interface Connection {
    id: string
    name: string
    token_hint: string
    created_at: string
    last_used_at: string | null
}

const fmt = (iso: string | null) =>
    iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'nunca'

/** Cartão "Conectar com o Claude": gera e desliga os links da conexão MCP. */
export default function ClaudeConnection() {
    const [connections, setConnections] = useState<Connection[]>([])
    const [loading, setLoading] = useState(true)
    const [creating, setCreating] = useState(false)
    const [newUrl, setNewUrl] = useState<string | null>(null)
    const [copied, setCopied] = useState(false)

    useEffect(() => {
        const load = async () => {
            try {
                const res = await fetch('/api/mcp-connections', { cache: 'no-store' })
                const data = await res.json()
                if (!res.ok) throw new Error(data.error || 'Falha ao carregar as conexões')
                setConnections(data.connections || [])
            } catch (e) {
                toast.error(e instanceof Error ? e.message : 'Falha ao carregar as conexões')
            } finally {
                setLoading(false)
            }
        }
        load()
    }, [])

    const create = async () => {
        setCreating(true)
        try {
            const res = await fetch('/api/mcp-connections', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: 'Claude' }),
            })
            const data = await res.json()
            if (!res.ok) throw new Error(data.error || 'Falha ao gerar o link')
            setNewUrl(data.url)
            setCopied(false)
            setConnections(prev => [data.connection, ...prev])
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'Falha ao gerar o link')
        } finally {
            setCreating(false)
        }
    }

    const copy = async () => {
        if (!newUrl) return
        try {
            await navigator.clipboard.writeText(newUrl)
            setCopied(true)
            toast.success('Link copiado!')
        } catch {
            toast.error('Não consegui copiar. Selecione o link e copie manualmente.')
        }
    }

    const revoke = async (id: string) => {
        if (!confirm('Desligar esta conexão? O Claude que usa este link perde o acesso na hora.')) return
        const res = await fetch(`/api/mcp-connections?id=${encodeURIComponent(id)}`, { method: 'DELETE' })
        if (res.ok) {
            setConnections(prev => prev.filter(c => c.id !== id))
            toast.success('Conexão desligada')
        } else {
            toast.error('Falha ao desligar a conexão')
        }
    }

    return (
        <div className="bg-white border border-slate-200 rounded-xl shadow-[0_1px_2px_rgba(16,24,40,0.04)] p-5 sm:p-6 space-y-4">
            <div>
                <h2 className="font-semibold text-slate-900 flex items-center gap-2">
                    <Bot className="w-4 h-4 text-emerald-600" />
                    Conectar com o Claude
                </h2>
                <p className="text-slate-500 text-sm mt-1">
                    Gere um link para o Claude cadastrar produtos, escrever o manual das campanhas e ajustar a IA por você.
                    Ele não envia mensagens para clientes, não apaga nada e não vê suas chaves.
                </p>
            </div>

            {newUrl && (
                <div className="space-y-3 bg-emerald-50 rounded-lg p-4">
                    <p className="text-sm font-medium text-slate-900">Seu link de conexão:</p>
                    <div className="flex gap-2">
                        <input
                            readOnly
                            value={newUrl}
                            onFocus={(e) => e.currentTarget.select()}
                            className="flex-1 min-w-0 bg-white border border-slate-200 rounded-lg px-3 h-9 text-xs text-slate-900 font-mono"
                        />
                        <button onClick={copy} className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium transition-colors">
                            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                            {copied ? 'Copiado' : 'Copiar'}
                        </button>
                    </div>
                    <p className="text-xs text-amber-700 flex gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        Este link funciona como uma senha: não mande para ninguém. Ele só aparece agora; se perder, gere outro e desligue o antigo.
                    </p>
                    <div className="text-xs text-slate-500 space-y-1">
                        <p className="font-medium text-slate-900">Como usar:</p>
                        <p>• <b>No site ou app do Claude:</b> Configurações → Conectores → Adicionar conector personalizado → dê o nome &quot;CodControl&quot; e cole o link.</p>
                        <p>• <b>No Claude Code:</b> peça &quot;adicione o servidor MCP codcontrol com este link&quot; e cole o link.</p>
                    </div>
                </div>
            )}

            {loading ? (
                <div className="flex justify-center py-2"><Loader2 className="w-5 h-5 text-emerald-600 animate-spin" /></div>
            ) : connections.length > 0 && (
                <div className="space-y-2">
                    {connections.map(c => (
                        <div key={c.id} className="flex items-center justify-between bg-slate-50 rounded-lg px-4 py-2.5 gap-3">
                            <div className="min-w-0">
                                <div className="text-sm font-medium text-slate-900">{c.name} <span className="text-slate-500 font-mono text-xs">…{c.token_hint}</span></div>
                                <div className="text-xs text-slate-500">Criado em {fmt(c.created_at)} · último uso: {fmt(c.last_used_at)}</div>
                            </div>
                            <button onClick={() => revoke(c.id)} className="text-rose-600 hover:text-rose-700 text-xs font-medium flex items-center gap-1 shrink-0">
                                <Trash2 className="w-3.5 h-3.5" />
                                Desligar
                            </button>
                        </div>
                    ))}
                </div>
            )}

            <button
                onClick={create}
                disabled={creating}
                className="inline-flex h-9 px-3.5 border border-slate-200 bg-white text-slate-700 font-medium rounded-lg hover:bg-slate-50 transition-colors flex items-center gap-2 text-sm disabled:opacity-60"
            >
                {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plug className="w-4 h-4" />}
                {creating ? 'Gerando...' : 'Gerar link de conexão'}
            </button>
        </div>
    )
}
