'use client'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Bot, Copy, Check, Loader2, Plug, Trash2, AlertTriangle, Eye, Pencil, ShieldCheck, History, MessageSquare, Smartphone, Monitor } from 'lucide-react'
import { PageShell, PageHeader, cardClass, buttonClass, EmptyState } from '@/components/ui/page'
import { cn } from '@/lib/utils'

type Level = 'ler' | 'editar' | 'total'

interface Connection {
    id: string
    name: string
    token_hint: string
    access_level: Level
    created_at: string
    last_used_at: string | null
}

interface Activity { tool: string; summary: string; created_at: string }

const LEVELS: { value: Level; label: string; icon: typeof Eye; desc: string }[] = [
    { value: 'ler', label: 'Só ver', icon: Eye, desc: 'Vê vendas, conversas, pedidos e produtos. Não muda nada.' },
    { value: 'editar', label: 'Ver e editar', icon: Pencil, desc: 'Também cadastra produtos, escreve campanhas, muda pedidos e pausa a IA numa conversa.' },
    { value: 'total', label: 'Acesso total', icon: ShieldCheck, desc: 'Também responde clientes (sempre te mostrando antes) e liga/desliga a IA.' },
]
const levelLabel = (l: Level) => LEVELS.find(x => x.value === l)?.label || l

const fmt = (iso: string | null) =>
    iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'nunca'

const EXAMPLES = [
    'Como foram as vendas hoje?',
    'Quem está esperando eu responder?',
    'Mostra a conversa da Maria e me sugere uma resposta.',
    'Marca o pedido da Ana como lançado na Logzz.',
    'Cria a ficha do produto novo com estes dados…',
    'Escreve o manual de vendas da campanha nova.',
]

export default function ConectarClaudePage() {
    const [connections, setConnections] = useState<Connection[]>([])
    const [activity, setActivity] = useState<Activity[]>([])
    const [loading, setLoading] = useState(true)
    const [creating, setCreating] = useState(false)
    const [name, setName] = useState('Claude')
    const [level, setLevel] = useState<Level>('editar')
    const [newUrl, setNewUrl] = useState<string | null>(null)
    const [copied, setCopied] = useState(false)

    const load = async () => {
        try {
            const res = await fetch('/api/mcp-connections', { cache: 'no-store' })
            const data = await res.json()
            if (!res.ok) throw new Error(data.error || 'Falha ao carregar as conexões')
            setConnections(data.connections || [])
            setActivity(data.activity || [])
        } catch (e) {
            toast.error(e instanceof Error ? e.message : 'Falha ao carregar as conexões')
        } finally {
            setLoading(false)
        }
    }

    useEffect(() => { load() }, [])

    const create = async () => {
        setCreating(true)
        try {
            const res = await fetch('/api/mcp-connections', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: name.trim() || 'Claude', level }),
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

    const changeLevel = async (c: Connection, next: Level) => {
        if (next === c.access_level) return
        const res = await fetch('/api/mcp-connections', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: c.id, level: next }),
        })
        if (res.ok) {
            setConnections(prev => prev.map(x => (x.id === c.id ? { ...x, access_level: next } : x)))
            toast.success(`Permissão mudada para "${levelLabel(next)}"`)
        } else {
            toast.error('Falha ao mudar a permissão')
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
        <PageShell>
            <PageHeader
                title="Conectar Claude"
                description="Converse com o Claude pelo celular ou computador e ele cuida do seu CRM: mostra as vendas, lê as conversas, cadastra produtos, escreve campanhas, mexe nos pedidos e até responde clientes com o seu ok."
            />

            <div className="grid gap-5 lg:grid-cols-5">
                <div className="space-y-5 lg:col-span-3">
                    {/* Criar link */}
                    <section className={cn(cardClass, 'p-5 space-y-4')}>
                        <div className="flex items-start gap-3">
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700"><Bot className="h-5 w-5" /></div>
                            <div>
                                <h2 className="text-base font-semibold text-slate-900">Gerar link de conexão</h2>
                                <p className="mt-0.5 text-sm text-slate-500">Escolha o que o Claude pode fazer. Dá para mudar depois.</p>
                            </div>
                        </div>

                        <div>
                            <label className="block text-[13px] font-medium text-slate-700 mb-1.5" htmlFor="conn-name">Nome do link</label>
                            <input
                                id="conn-name"
                                value={name}
                                maxLength={60}
                                onChange={(e) => setName(e.target.value)}
                                placeholder="Ex.: Claude do celular"
                                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 h-10 text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
                            />
                        </div>

                        <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Permissão">
                            {LEVELS.map(l => (
                                <button
                                    key={l.value}
                                    type="button"
                                    role="radio"
                                    aria-checked={level === l.value}
                                    onClick={() => setLevel(l.value)}
                                    className={cn(
                                        'rounded-lg border p-3 text-left transition-colors',
                                        level === l.value ? 'border-emerald-500 bg-emerald-50 ring-2 ring-emerald-500/20' : 'border-slate-200 hover:bg-slate-50',
                                    )}
                                >
                                    <span className="flex items-center gap-1.5 text-sm font-medium text-slate-900"><l.icon className="h-4 w-4 text-emerald-600" />{l.label}</span>
                                    <span className="mt-1 block text-xs text-slate-500 leading-5">{l.desc}</span>
                                </button>
                            ))}
                        </div>

                        <button onClick={create} disabled={creating} className={buttonClass.primary}>
                            {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plug className="h-4 w-4" />}
                            {creating ? 'Gerando...' : 'Gerar link'}
                        </button>

                        {newUrl && (
                            <div className="space-y-3 rounded-lg bg-emerald-50 p-4">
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
                                <p className="flex gap-1.5 text-xs text-amber-700">
                                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                                    Este link funciona como uma senha: não mande para ninguém. Ele só aparece agora; se perder, gere outro e desligue o antigo.
                                </p>
                            </div>
                        )}
                    </section>

                    {/* Conexões */}
                    <section className={cn(cardClass, 'p-5')}>
                        <h2 className="text-base font-semibold text-slate-900">Conexões ativas</h2>
                        {loading ? (
                            <div className="flex justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-emerald-600" /></div>
                        ) : connections.length === 0 ? (
                            <p className="mt-2 text-sm text-slate-500">Nenhuma conexão ainda. Gere um link acima.</p>
                        ) : (
                            <div className="mt-3 space-y-2">
                                {connections.map(c => (
                                    <div key={c.id} className="flex flex-col gap-3 rounded-lg bg-slate-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                                        <div className="min-w-0">
                                            <div className="text-sm font-medium text-slate-900">{c.name} <span className="font-mono text-xs text-slate-500">…{c.token_hint}</span></div>
                                            <div className="text-xs text-slate-500">Criado em {fmt(c.created_at)} · último uso: {fmt(c.last_used_at)}</div>
                                        </div>
                                        <div className="flex items-center gap-3">
                                            <select
                                                aria-label="Permissão"
                                                value={c.access_level}
                                                onChange={(e) => changeLevel(c, e.target.value as Level)}
                                                className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-700"
                                            >
                                                {LEVELS.map(l => <option key={l.value} value={l.value}>{l.label}</option>)}
                                            </select>
                                            <button onClick={() => revoke(c.id)} className="flex shrink-0 items-center gap-1 text-xs font-medium text-rose-600 hover:text-rose-700">
                                                <Trash2 className="h-3.5 w-3.5" /> Desligar
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </section>

                    {/* Histórico */}
                    <section className={cn(cardClass, 'p-5')}>
                        <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900"><History className="h-4 w-4 text-slate-500" /> O que o Claude fez</h2>
                        {activity.length === 0 ? (
                            <EmptyState icon={<History className="h-5 w-5" />} title="Nada ainda">
                                Tudo o que o Claude mudar ou enviar aparece aqui.
                            </EmptyState>
                        ) : (
                            <ul className="mt-3 divide-y divide-slate-100">
                                {activity.map((a, i) => (
                                    <li key={i} className="py-2.5 text-sm">
                                        <span className="text-xs text-slate-400">{fmt(a.created_at)}</span>
                                        <p className="text-slate-700">{a.summary}</p>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </section>
                </div>

                <div className="space-y-5 lg:col-span-2">
                    {/* Como conectar */}
                    <section className={cn(cardClass, 'p-5')}>
                        <h2 className="text-base font-semibold text-slate-900">Como conectar</h2>
                        <div className="mt-3 space-y-4 text-sm text-slate-600">
                            <div>
                                <p className="flex items-center gap-1.5 font-medium text-slate-800"><Monitor className="h-4 w-4" /> No site do Claude (claude.ai)</p>
                                <ol className="mt-1.5 list-decimal space-y-1 pl-5">
                                    <li>Abra <b>Configurações</b> → <b>Conectores</b>.</li>
                                    <li>Toque em <b>Adicionar conector personalizado</b>.</li>
                                    <li>Nome: <b>CodControl</b>. Cole o link e salve.</li>
                                </ol>
                            </div>
                            <div>
                                <p className="flex items-center gap-1.5 font-medium text-slate-800"><Smartphone className="h-4 w-4" /> No celular (app do Claude)</p>
                                <p className="mt-1.5">Depois de adicionar no site, o conector aparece sozinho no app do celular com a mesma conta. É só pedir.</p>
                            </div>
                            <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-500">O Claude pede sua permissão antes de usar cada ferramenta. Para mensagens a clientes ele sempre mostra o texto antes de enviar.</p>
                        </div>
                    </section>

                    {/* Exemplos */}
                    <section className={cn(cardClass, 'p-5')}>
                        <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900"><MessageSquare className="h-4 w-4 text-slate-500" /> O que pedir</h2>
                        <ul className="mt-3 space-y-2">
                            {EXAMPLES.map(e => (
                                <li key={e} className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">“{e}”</li>
                            ))}
                        </ul>
                    </section>

                    {/* Segurança */}
                    <section className={cn(cardClass, 'p-5')}>
                        <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900"><ShieldCheck className="h-4 w-4 text-emerald-600" /> O que o Claude nunca faz</h2>
                        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate-600">
                            <li>Apagar dados, conversas ou pedidos.</li>
                            <li>Ver suas chaves de API e senhas.</li>
                            <li>Mexer no seu plano ou pagamento.</li>
                            <li>Disparo em massa (no máximo 20 mensagens por hora, uma cliente por vez).</li>
                            <li>Falar com quem pediu para não receber mensagens.</li>
                        </ul>
                    </section>
                </div>
            </div>
        </PageShell>
    )
}
