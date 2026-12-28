'use client'
import { Suspense, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { toast } from 'sonner'
import { Loader2, Instagram, Plus, ImagePlus, X, Sparkles, CalendarClock, ExternalLink, RotateCcw, Ban, Unplug, Video } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { PageShell, PageHeader, Card, EmptyState, cardClass, buttonClass } from '@/components/ui/page'
import { cn } from '@/lib/utils'
import {
    STATUS_LABEL, CAPTION_MAX, CAROUSEL_MAX, IMAGE_TYPES, VIDEO_TYPES, MAX_FILE_BYTES, SOCIAL_BUCKET, countHashtags, isVideoUrl,
    type SocialMediaType, type SocialPostStatus,
} from '@/services/social/rules'
import { DirectCard } from './DirectCard'

interface Account { id: string; platform: string; username: string | null; picture_url: string | null; status: string; last_error: string | null }
interface Post {
    id: string; account_id: string; media_type: SocialMediaType; media_urls: string[]; caption: string; scheduled_at: string
    status: SocialPostStatus; permalink: string | null; error: string | null; published_at: string | null
}
interface Overview { ready: boolean; accounts: Account[]; posts: Post[] }

const inputClass = 'w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500'
const TYPE_LABEL: Record<SocialMediaType, string> = { IMAGE: 'Foto', CAROUSEL: 'Carrossel', REELS: 'Reels' }
const STATUS_TONE: Record<SocialPostStatus, string> = {
    agendado: 'bg-slate-100 text-slate-700', publicando: 'bg-sky-50 text-sky-700', publicado: 'bg-emerald-50 text-emerald-700',
    erro: 'bg-rose-50 text-rose-700', cancelado: 'bg-slate-50 text-slate-400',
}
const CONNECT_ERRORS: Record<string, string> = {
    config: 'A ligação com o Instagram ainda está sendo configurada. Tente mais tarde.',
    cancelado: 'A conexão com o Instagram foi cancelada.',
    sessao: 'A conexão demorou demais. Clique em "Conectar Instagram" de novo.',
    conexao: 'Não consegui conectar o Instagram. Confira se a conta é Profissional (Comercial ou Criador) e tente de novo.',
    direct_admin: 'A IA no Direct ainda não está liberada para a sua conta.',
    direct_permissao: 'Para a IA responder, deixe marcada a permissão de mensagens na tela do Instagram.',
    direct_outra: 'Essa conta do Instagram já está ligada em outra conta do CodControl.',
    direct: 'O Instagram conectou, mas não consegui ligar o Direct. Tente de novo.',
}

/** Data/hora local no formato do campo datetime-local. */
function localInputValue(d: Date): string {
    const p = (n: number) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

async function uploadFile(file: File): Promise<string> {
    const res = await fetch('/api/social/upload-url', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ contentType: file.type, size: file.size }) })
    const json = await res.json()
    if (!res.ok) throw new Error(json.error || 'Não consegui enviar o arquivo.')
    const { error } = await supabase.storage.from(SOCIAL_BUCKET).uploadToSignedUrl(json.path, json.token, file, { contentType: file.type })
    if (error) throw new Error('Não consegui enviar o arquivo. Confira a internet e tente de novo.')
    return json.publicUrl as string
}

function NewPost({ accounts, onDone, onCancel }: { accounts: Account[]; onDone: () => void; onCancel: () => void }) {
    const [accountId, setAccountId] = useState(accounts[0]?.id || '')
    const [type, setType] = useState<SocialMediaType>('IMAGE')
    const [media, setMedia] = useState<string[]>([])
    const [uploading, setUploading] = useState(false)
    const [caption, setCaption] = useState('')
    const [idea, setIdea] = useState('')
    const [writing, setWriting] = useState(false)
    const [when, setWhen] = useState<'agora' | 'agendar'>('agendar')
    const [at, setAt] = useState(() => localInputValue(new Date(Date.now() + 60 * 60_000)))
    const [sending, setSending] = useState(false)

    const accept = type === 'IMAGE' ? IMAGE_TYPES.join(',') : type === 'REELS' ? VIDEO_TYPES.join(',') : [...IMAGE_TYPES, ...VIDEO_TYPES].join(',')
    const maxFiles = type === 'CAROUSEL' ? CAROUSEL_MAX : 1

    const onFiles = async (files: FileList | null) => {
        if (!files?.length) return
        setUploading(true)
        const next = type === 'CAROUSEL' ? [...media] : []
        for (const f of Array.from(files).slice(0, maxFiles - next.length)) {
            if (!accept.split(',').includes(f.type)) { toast.error(type === 'REELS' ? 'Use vídeo MP4 ou MOV.' : 'O Instagram só aceita foto em JPG.'); continue }
            if (f.size > MAX_FILE_BYTES) { toast.error('O arquivo passa de 100 MB.'); continue }
            try { next.push(await uploadFile(f)) } catch (err) { toast.error(err instanceof Error ? err.message : 'Erro no envio.') }
        }
        setMedia(next)
        setUploading(false)
    }

    const writeCaption = async () => {
        setWriting(true)
        try {
            const res = await fetch('/api/social/caption', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idea }) })
            const json = await res.json()
            if (!res.ok) throw new Error(json.error || 'Erro')
            setCaption(json.caption)
        } catch (err) {
            toast.error(err instanceof Error ? err.message : 'A IA não respondeu agora.')
        } finally {
            setWriting(false)
        }
    }

    const submit = async () => {
        setSending(true)
        try {
            const scheduledAt = when === 'agora' ? '' : new Date(at).toISOString()
            const res = await fetch('/api/social/posts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accountId, mediaType: type, mediaUrls: media, caption, scheduledAt }) })
            const json = await res.json()
            if (!res.ok) throw new Error(json.error || 'Erro')
            toast.success(when === 'agora' ? 'Post na fila: sai em até 2 minutos.' : 'Post agendado.')
            onDone()
        } catch (err) {
            toast.error(err instanceof Error ? err.message : 'Não consegui salvar o post.')
        } finally {
            setSending(false)
        }
    }

    return (
        <Card className="space-y-5">
            <h2 className="font-semibold text-slate-900">Novo post no Instagram</h2>

            {accounts.length > 1 && (
                <label className="block">
                    <span className="text-sm font-medium text-slate-700">Conta</span>
                    <select className={cn(inputClass, 'mt-1')} value={accountId} onChange={e => setAccountId(e.target.value)}>
                        {accounts.map(a => <option key={a.id} value={a.id}>@{a.username}</option>)}
                    </select>
                </label>
            )}

            <div>
                <span className="text-sm font-medium text-slate-700">Tipo</span>
                <div className="mt-2 flex gap-2">
                    {(['IMAGE', 'CAROUSEL', 'REELS'] as SocialMediaType[]).map(t => (
                        <button key={t} type="button" onClick={() => { setType(t); setMedia([]) }} className={cn(buttonClass.secondary, type === t && 'ring-2 ring-emerald-500')}>{TYPE_LABEL[t]}</button>
                    ))}
                </div>
            </div>

            <div>
                <span className="text-sm font-medium text-slate-700">{type === 'REELS' ? 'Vídeo' : type === 'CAROUSEL' ? `Fotos ou vídeos (2 a ${CAROUSEL_MAX})` : 'Foto'}</span>
                <div className="mt-2 flex flex-wrap gap-2">
                    {media.map(m => (
                        <div key={m} className="relative w-24 h-24 rounded-lg overflow-hidden border border-slate-200 bg-slate-50 flex items-center justify-center">
                            {isVideoUrl(m)
                                ? <Video className="w-6 h-6 text-slate-400" />
                                /* eslint-disable-next-line @next/next/no-img-element */
                                : <img src={m} alt="" className="w-full h-full object-cover" />}
                            <button type="button" aria-label="Tirar" onClick={() => setMedia(media.filter(x => x !== m))} className="absolute top-1 right-1 bg-white/90 rounded-full p-0.5"><X className="w-3 h-3" /></button>
                        </div>
                    ))}
                    {media.length < maxFiles && (
                        <label className="w-24 h-24 rounded-lg border border-dashed border-slate-300 flex flex-col items-center justify-center text-xs text-slate-500 cursor-pointer hover:bg-slate-50">
                            {uploading ? <Loader2 className="w-5 h-5 animate-spin" /> : <ImagePlus className="w-5 h-5" />}
                            <span className="mt-1">{uploading ? 'Enviando…' : 'Escolher'}</span>
                            <input type="file" accept={accept} multiple={type === 'CAROUSEL'} className="hidden" disabled={uploading} onChange={e => { onFiles(e.target.files); e.target.value = '' }} />
                        </label>
                    )}
                </div>
                <p className="text-xs text-slate-500 mt-1">Foto em JPG; vídeo em MP4 ou MOV, até 100 MB. Melhor formato: vertical (4:5 para foto, 9:16 para Reels).</p>
            </div>

            <div>
                <span className="text-sm font-medium text-slate-700">Legenda</span>
                <textarea className={cn(inputClass, 'mt-1 min-h-[120px]')} value={caption} maxLength={CAPTION_MAX} onChange={e => setCaption(e.target.value)} placeholder="Escreva a legenda do post…" />
                <p className="text-xs text-slate-500">{caption.length}/{CAPTION_MAX} · {countHashtags(caption)} hashtags (máximo 30)</p>
                <div className="mt-2 flex flex-col sm:flex-row gap-2">
                    <input className={inputClass} value={idea} maxLength={1500} onChange={e => setIdea(e.target.value)} placeholder="Ideia do post: Body modelador, paga na entrega, afina a cintura…" />
                    <button type="button" className={cn(buttonClass.secondary, 'shrink-0')} onClick={writeCaption} disabled={writing}>
                        {writing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />} Escrever com IA
                    </button>
                </div>
                <p className="text-xs text-slate-500 mt-1">A IA usa os seus créditos de IA (custa centavos). Confira o texto antes de postar.</p>
            </div>

            <div>
                <span className="text-sm font-medium text-slate-700">Quando postar</span>
                <div className="mt-2 flex flex-wrap gap-2 items-center">
                    <button type="button" onClick={() => setWhen('agora')} className={cn(buttonClass.secondary, when === 'agora' && 'ring-2 ring-emerald-500')}>Postar agora</button>
                    <button type="button" onClick={() => setWhen('agendar')} className={cn(buttonClass.secondary, when === 'agendar' && 'ring-2 ring-emerald-500')}>Agendar</button>
                    {when === 'agendar' && <input type="datetime-local" className={cn(inputClass, 'w-auto')} value={at} onChange={e => setAt(e.target.value)} />}
                </div>
            </div>

            <div className="flex gap-2 justify-end">
                <button className={buttonClass.secondary} onClick={onCancel} disabled={sending}>Voltar</button>
                <button className={buttonClass.primary} onClick={submit} disabled={sending || uploading}>
                    {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <CalendarClock className="w-4 h-4" />} {when === 'agora' ? 'Postar agora' : 'Agendar post'}
                </button>
            </div>
        </Card>
    )
}

function RedesSociais() {
    const params = useSearchParams()
    const [data, setData] = useState<Overview | null>(null)
    const [loading, setLoading] = useState(true)
    const [creating, setCreating] = useState(false)
    const [busy, setBusy] = useState<string | null>(null)

    const load = async () => {
        setLoading(true)
        try {
            const res = await fetch('/api/social', { cache: 'no-store' })
            const json = await res.json()
            if (!res.ok) throw new Error(json.error || 'Erro')
            setData(json)
        } catch (err) {
            toast.error(err instanceof Error ? err.message : 'Não consegui carregar.')
        } finally {
            setLoading(false)
        }
    }
    useEffect(() => { load() }, [])
    useEffect(() => {
        if (params.get('conectado')) toast.success('Instagram conectado!')
        if (params.get('direct') === 'ligado') toast.success('IA no Direct ligada!')
        const err = params.get('erro')
        if (err) toast.error(CONNECT_ERRORS[err] || 'Não consegui conectar o Instagram.')
    }, [params])
    // Atualiza sozinho enquanto algum post está saindo.
    useEffect(() => {
        if (!data?.posts.some(p => p.status === 'publicando' || (p.status === 'agendado' && new Date(p.scheduled_at).getTime() < Date.now() + 120_000))) return
        const t = setInterval(load, 20_000)
        return () => clearInterval(t)
    }, [data])

    const act = async (id: string, action: 'cancelar' | 'tentar_de_novo') => {
        setBusy(id)
        try {
            const res = await fetch('/api/social/posts', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, action }) })
            const json = await res.json()
            if (!res.ok) throw new Error(json.error || 'Erro')
            toast.success(action === 'cancelar' ? 'Post cancelado.' : 'Vou tentar postar de novo agora.')
            await load()
        } catch (err) {
            toast.error(err instanceof Error ? err.message : 'Não consegui.')
        } finally {
            setBusy(null)
        }
    }

    const disconnect = async (a: Account) => {
        if (!confirm(`Desconectar @${a.username}? Os posts agendados dessa conta serão cancelados.`)) return
        setBusy(a.id)
        try {
            const res = await fetch(`/api/social/accounts?id=${a.id}`, { method: 'DELETE' })
            if (!res.ok) throw new Error((await res.json()).error || 'Erro')
            toast.success('Instagram desconectado.')
            await load()
        } catch (err) {
            toast.error(err instanceof Error ? err.message : 'Não consegui.')
        } finally {
            setBusy(null)
        }
    }

    const connected = useMemo(() => (data?.accounts || []).filter(a => a.status === 'conectado'), [data])
    const byAccount = useMemo(() => new Map((data?.accounts || []).map(a => [a.id, a])), [data])

    if (loading && !data) return <PageShell><div className="flex items-center gap-2 text-slate-500"><Loader2 className="w-4 h-4 animate-spin" /> Carregando…</div></PageShell>
    if (!data) return <PageShell><p className="text-slate-500">Não consegui carregar. Atualize a página.</p></PageShell>

    return (
        <PageShell>
            <PageHeader
                title="Redes sociais"
                description="Conecte o Instagram da loja, crie posts e agende: o CodControl publica sozinho no horário."
                actions={connected.length > 0 && !creating && <button className={buttonClass.primary} onClick={() => setCreating(true)}><Plus className="w-4 h-4" /> Novo post</button>}
            />

            <div className="grid gap-3 md:grid-cols-3">
                <div className={cn(cardClass, 'p-4')}>
                    <p className="font-medium text-slate-900 flex items-center gap-2"><Instagram className="w-4 h-4" /> Instagram</p>
                    {data.accounts.length === 0 && <p className="text-sm text-slate-500 mt-1">A conta precisa ser Profissional (Comercial ou Criador de conteúdo).</p>}
                    {data.accounts.map(a => (
                        <div key={a.id} className="mt-2 flex items-center justify-between gap-2">
                            <span className="text-sm">@{a.username} {a.status === 'conectado'
                                ? <span className="text-xs text-emerald-700">· conectado</span>
                                : <span className="text-xs text-rose-600">· precisa conectar de novo</span>}</span>
                            <button className="text-xs text-slate-500 hover:text-rose-600 inline-flex items-center gap-1" disabled={busy === a.id} onClick={() => disconnect(a)}><Unplug className="w-3 h-3" /> Desconectar</button>
                        </div>
                    ))}
                    {data.ready
                        ? <a href="/api/social/instagram/connect" className={cn(buttonClass.secondary, 'mt-3')}><Instagram className="w-4 h-4" /> {data.accounts.length ? 'Conectar outra / de novo' : 'Conectar Instagram'}</a>
                        : <p className="mt-3 text-xs text-slate-500 bg-slate-50 rounded-lg px-3 py-2">Disponível em breve.</p>}
                </div>
                <div className={cn(cardClass, 'p-4 text-slate-500')}><p className="font-medium">TikTok</p><p className="text-sm mt-1">Em breve.</p></div>
                <div className={cn(cardClass, 'p-4 text-slate-500')}><p className="font-medium">YouTube</p><p className="text-sm mt-1">Em breve.</p></div>
            </div>

            <DirectCard key={data.accounts.map(a => a.status).join()} />

            {creating && <NewPost accounts={connected} onCancel={() => setCreating(false)} onDone={() => { setCreating(false); load() }} />}

            {data.posts.length === 0 && !creating && (
                <EmptyState icon={<CalendarClock className="w-6 h-6" />} title="Agende o seu primeiro post">
                    {connected.length ? 'Clique em "Novo post", escolha a foto ou o vídeo e o horário.' : 'Conecte o Instagram para começar.'}
                </EmptyState>
            )}

            {data.posts.length > 0 && (
                <div className="space-y-2">
                    <h2 className="text-sm font-semibold text-slate-700">Calendário</h2>
                    {data.posts.map(p => (
                        <div key={p.id} className={cn(cardClass, 'p-3 flex gap-3 items-start')}>
                            <div className="w-14 h-14 rounded-lg overflow-hidden bg-slate-50 border border-slate-200 shrink-0 flex items-center justify-center">
                                {p.media_urls[0] && !isVideoUrl(p.media_urls[0])
                                    /* eslint-disable-next-line @next/next/no-img-element */
                                    ? <img src={p.media_urls[0]} alt="" className="w-full h-full object-cover" />
                                    : <Video className="w-5 h-5 text-slate-400" />}
                            </div>
                            <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                    <span className={cn('text-xs font-medium rounded-full px-2 py-0.5', STATUS_TONE[p.status])}>{STATUS_LABEL[p.status]}</span>
                                    <span className="text-xs text-slate-500">{TYPE_LABEL[p.media_type]} · @{byAccount.get(p.account_id)?.username || '—'} · {new Date(p.published_at || p.scheduled_at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</span>
                                </div>
                                <p className="text-sm text-slate-700 mt-1 line-clamp-2">{p.caption || <span className="text-slate-400">Sem legenda</span>}</p>
                                {p.error && <p className="text-xs text-rose-600 mt-1">{p.error}</p>}
                            </div>
                            <div className="flex flex-col gap-1 shrink-0">
                                {p.permalink && <a href={p.permalink} target="_blank" rel="noreferrer" className="text-xs text-emerald-700 inline-flex items-center gap-1">Ver post <ExternalLink className="w-3 h-3" /></a>}
                                {p.status === 'agendado' && <button className="text-xs text-slate-500 hover:text-rose-600 inline-flex items-center gap-1" disabled={busy === p.id} onClick={() => act(p.id, 'cancelar')}><Ban className="w-3 h-3" /> Cancelar</button>}
                                {p.status === 'erro' && <button className="text-xs text-slate-600 inline-flex items-center gap-1" disabled={busy === p.id} onClick={() => act(p.id, 'tentar_de_novo')}><RotateCcw className="w-3 h-3" /> Tentar de novo</button>}
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </PageShell>
    )
}

export default function RedesSociaisPage() {
    return <Suspense fallback={null}><RedesSociais /></Suspense>
}
