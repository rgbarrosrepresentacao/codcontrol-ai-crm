'use client'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { AlertTriangle, BadgeCheck, Loader2, Pause, Play, RefreshCw, Send, ShieldCheck, X } from 'lucide-react'
import { PageShell, PageHeader, cardClass, buttonClass } from '@/components/ui/page'
import { cn } from '@/lib/utils'
import {
  BROADCAST_FOOTER, DAYS_OPTIONS, MAX_TEXT, PRICE_PER_MESSAGE, fillBroadcast, textProblem, toMetaBody,
  type Excluded, type Who,
} from '@/services/broadcast/broadcast-text'
import type { BroadcastOverview, BroadcastSummary, BroadcastTemplate } from '@/services/broadcast/broadcast'

const WHO_LABEL: Record<Who, string> = {
  todos: 'Todos que já conversaram',
  compraram: 'Quem já comprou',
  nao_compraram: 'Quem conversou e ainda não comprou',
  etapa: 'Uma etapa do CRM',
}
const DAYS_LABEL: Record<number, string> = { 30: 'nos últimos 30 dias', 90: 'nos últimos 90 dias', 180: 'nos últimos 6 meses', 0: 'em qualquer época' }
const EXCLUDED_LABEL: Record<keyof Excluded, string> = {
  saiu: 'pediram para não receber', atendimento: 'esperando atendimento', pedido: 'com pedido em andamento',
  recente: 'receberam um disparo nesta semana', semNumero: 'sem número de WhatsApp',
}
const STATE_SUFFIX: Record<string, string> = { em_analise: 'em análise na Meta', recusado: 'recusada', bloqueado: 'pausada pela Meta' }
const STATUS: Record<string, { text: string; className: string }> = {
  enviando: { text: 'Enviando', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  pausado: { text: 'Pausado', className: 'bg-amber-50 text-amber-700 border-amber-200' },
  concluido: { text: 'Concluído', className: 'bg-slate-50 text-slate-600 border-slate-200' },
  cancelado: { text: 'Cancelado', className: 'bg-slate-50 text-slate-500 border-slate-200' },
}

const NO_CONNECTION = 'Não consegui falar com o CRM agora. Confira a internet e tente de novo.'
const friendly = (err: unknown, fallback: string) =>
  err instanceof TypeError ? NO_CONNECTION : err instanceof Error && err.message ? err.message : fallback
const money = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const when = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })
const keyOf = (t: BroadcastTemplate) => `${t.name}|${t.language}`
const usable = (t: BroadcastTemplate) => t.state === 'aprovado' && !t.problem
/** Texto curto para a lista de mensagens, com [nome] no lugar do campo da Meta. */
const short = (body: string) => {
  const text = body.replace(/\{\{1\}\}/g, '[nome]')
  return text.length > 60 ? `${text.slice(0, 60)}…` : text
}

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init)
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((data as { error?: string }).error || 'Não foi possível agora.')
  return data as T
}
const json = (method: string, body: unknown): RequestInit => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

interface Count { total: number; eligible: number; excluded: Excluded }

function Bubble({ text }: { text: string }) {
  return <p className="whitespace-pre-wrap rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-sm text-slate-700">{text}</p>
}

function Progress({ b }: { b: BroadcastSummary }) {
  const c = b.counts
  const done = c.enviado + c.falhou + c.pulado
  const pct = b.total ? Math.min(100, Math.round((done / b.total) * 100)) : 0
  return (
    <div className="space-y-1.5">
      <div className="h-2 rounded-full bg-slate-100 overflow-hidden"><div className="h-full bg-emerald-500" style={{ width: `${pct}%` }} /></div>
      <p className="text-xs text-slate-500">
        {done} de {b.total} · enviadas {c.enviado} · entregues {c.entregue} · lidas {c.lido}
        {c.falhou > 0 && ` · falharam ${c.falhou}`}{c.pulado > 0 && ` · não saíram ${c.pulado}`}
      </p>
    </div>
  )
}

export default function DisparoPage() {
  const [data, setData] = useState<BroadcastOverview | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [chosen, setChosen] = useState('')
  const [writing, setWriting] = useState(false)
  const [text, setText] = useState('')
  const [who, setWho] = useState<Who>('todos')
  const [stage, setStage] = useState('')
  const [days, setDays] = useState<number>(90)
  const [count, setCount] = useState<Count | null>(null)
  const [countError, setCountError] = useState('')
  const [confirmed, setConfirmed] = useState(false)

  const load = useCallback(async () => {
    try {
      const d = await call<BroadcastOverview>('/api/broadcasts', { cache: 'no-store' })
      setData(d)
      setError('')
      setChosen(c => c || (d.templates?.find(usable) ? keyOf(d.templates.find(usable)!) : ''))
    } catch (err) {
      setError(friendly(err, 'Não foi possível carregar.'))
    }
  }, [])

  useEffect(() => { load() }, [load])

  const active = data?.broadcasts.find(b => b.status === 'enviando' || b.status === 'pausado')
  const history = data?.broadcasts.filter(b => b !== active) || []
  const template = data?.templates?.find(t => keyOf(t) === chosen)

  // Enquanto envia, atualiza sozinho.
  useEffect(() => {
    if (active?.status !== 'enviando') return
    const timer = setInterval(load, 30_000)
    return () => clearInterval(timer)
  }, [active?.status, load])

  const ready = !!data?.official && data.tableReady && !active
  useEffect(() => {
    if (!ready) return
    if (who === 'etapa' && !stage) { setCount(null); return }
    let cancelled = false
    setCount(null)
    setCountError('')
    call<Count>('/api/broadcasts/audience', json('POST', { who, stage: who === 'etapa' ? stage : null, days }))
      .then(r => { if (!cancelled) setCount(r) })
      .catch(err => { if (!cancelled) setCountError(friendly(err, 'Não consegui contar agora.')) })
    return () => { cancelled = true }
  }, [ready, who, stage, days])

  async function run(key: string, action: () => Promise<void>) {
    setBusy(key)
    try {
      await action()
    } catch (err) {
      toast.error(friendly(err, 'Não foi possível agora.'))
    } finally {
      setBusy('')
    }
  }

  const sendTemplate = () => run('template', async () => {
    await call('/api/broadcasts/template', json('POST', { text }))
    toast.success('Enviada para a Meta. Quando aprovar, ela aparece na lista (toque em Atualizar).')
    setWriting(false)
    setText('')
    await load()
  })

  const test = () => run('test', async () => {
    await call('/api/broadcasts/test', json('POST', { templateName: template!.name, templateLanguage: template!.language }))
    toast.success('Teste enviado para o seu WhatsApp de avisos.')
  })

  const start = () => {
    if (!template || !count?.total) return
    if (!window.confirm(`Enviar para ${count.total} pessoa(s)? A Meta cobra cada mensagem (até ${money(count.total * PRICE_PER_MESSAGE)}).`)) return
    run('start', async () => {
      await call('/api/broadcasts', json('POST', {
        templateName: template.name, templateLanguage: template.language,
        audience: { who, stage: who === 'etapa' ? stage : null, days }, confirmed,
      }))
      toast.success('Disparo criado. Começa em até 2 minutos (das 8h às 21h).')
      setConfirmed(false)
      await load()
    })
  }

  const change = (id: string, action: 'pausar' | 'retomar' | 'cancelar') => {
    if (action === 'cancelar' && !window.confirm('Cancelar o disparo? Quem ainda não recebeu não vai receber.')) return
    run(action, async () => {
      await call(`/api/broadcasts/${id}`, json('PATCH', { action }))
      await load()
    })
  }

  const problem = text ? textProblem(text) : null
  const preview = writing && text ? fillBroadcast(toMetaBody(text).body, 'Maria', BROADCAST_FOOTER)
    : template ? fillBroadcast(template.body, 'Maria', template.footer) : ''
  const perDay = data?.dailyCap || 200

  return (
    <PageShell>
      <PageHeader
        title="Disparo para clientes"
        description="Mande uma oferta para quem já conversou com a sua loja. Sai só pelo número oficial (API da Meta), com a mensagem aprovada pela Meta."
        actions={<button onClick={() => { load() }} className={buttonClass.secondary}><RefreshCw size={15} /> Atualizar</button>}
      />

      <div className="flex gap-2 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
        <ShieldCheck className="w-4 h-4 mt-0.5 shrink-0" />
        <p>A Meta cobra cada mensagem de propaganda (cerca de {money(PRICE_PER_MESSAGE)}). Saem no máximo {perDay} por dia, das 8h às 21h, e a mesma pessoa recebe no máximo 1 por semana. Quem responde &quot;SAIR&quot; não recebe mais nada automático.</p>
      </div>

      {!data && !error && <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-slate-400" /></div>}
      {error && <div className={cn(cardClass, 'p-4 text-sm text-rose-700 flex gap-2')}><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />{error}</div>}
      {data && !data.tableReady && <div className={cn(cardClass, 'p-4 text-sm text-amber-700')}>O disparo ainda não foi ativado no banco.</div>}
      {data && !data.official && (
        <div className={cn(cardClass, 'p-4 text-sm text-slate-700')}>
          Para usar, conecte primeiro o número oficial (API da Meta) em <Link href="/dashboard/admin/meta-api" className="text-emerald-700 font-medium underline">API Oficial</Link>.
        </div>
      )}

      {active && (
        <div className={cn(cardClass, 'p-4 space-y-3')}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold text-slate-900">Disparo em andamento <span className={cn('ml-1 text-xs border rounded-full px-2 py-0.5', STATUS[active.status].className)}>{STATUS[active.status].text}</span></h2>
            <div className="flex gap-2">
              {active.status === 'enviando'
                ? <button disabled={!!busy} onClick={() => change(active.id, 'pausar')} className={buttonClass.secondary}><Pause size={15} /> Pausar</button>
                : <button disabled={!!busy} onClick={() => change(active.id, 'retomar')} className={buttonClass.primary}><Play size={15} /> Retomar</button>}
              <button disabled={!!busy} onClick={() => change(active.id, 'cancelar')} className={buttonClass.secondary}><X size={15} /> Cancelar</button>
            </div>
          </div>
          {active.detail && <p className="text-sm text-amber-700">{active.detail}</p>}
          <Bubble text={active.preview} />
          <Progress b={active} />
          {data!.sentToday >= perDay && <p className="text-xs text-slate-500">Chegou no limite de hoje: continua amanhã.</p>}
        </div>
      )}

      {ready && (
        <div className={cn(cardClass, 'p-4 space-y-5')}>
          <section className="space-y-2">
            <h2 className="font-semibold text-slate-900">1. A mensagem</h2>
            {!writing && (
              <>
                {data!.templates === null && <p className="text-sm text-amber-700">Não consegui ver as mensagens na Meta agora. Toque em Atualizar.</p>}
                {data!.templates && data!.templates.length > 0 && (
                  <select value={chosen} onChange={e => setChosen(e.target.value)} className="w-full max-w-xl h-9 rounded-lg border border-slate-200 px-2 text-sm bg-white">
                    <option value="">Escolha a mensagem</option>
                    {data!.templates.map(t => (
                      <option key={keyOf(t)} value={keyOf(t)} disabled={!usable(t)}>
                        {short(t.body)}{t.state !== 'aprovado' ? ` — ${STATE_SUFFIX[t.state] || t.state}` : t.problem ? ' — não dá para usar aqui' : ''}
                      </option>
                    ))}
                  </select>
                )}
                {data!.templates?.length === 0 && <p className="text-sm text-slate-500">Você ainda não tem mensagem de oferta aprovada. Escreva a primeira.</p>}
                <button onClick={() => setWriting(true)} className={buttonClass.secondary}>Escrever nova mensagem</button>
              </>
            )}
            {writing && (
              <div className="space-y-2 max-w-xl">
                <textarea value={text} onChange={e => setText(e.target.value)} rows={5} maxLength={MAX_TEXT}
                  placeholder="Oi {{nome}}! Chegou novidade aqui na loja: ... Quer saber mais? É só responder esta mensagem."
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
                <p className="text-xs text-slate-500">Escreva {'{{nome}}'} onde quiser o primeiro nome da pessoa. O rodapé &quot;{BROADCAST_FOOTER}&quot; entra sozinho.</p>
                {problem && <p className="text-xs text-rose-700">{problem}</p>}
                <div className="flex flex-wrap gap-2">
                  <button disabled={!text || !!problem || !!busy} onClick={sendTemplate} className={buttonClass.primary}>
                    {busy === 'template' ? <Loader2 size={15} className="animate-spin" /> : <BadgeCheck size={15} />} Enviar para a Meta aprovar
                  </button>
                  <button onClick={() => setWriting(false)} className={buttonClass.secondary}>Voltar</button>
                </div>
              </div>
            )}
            {preview && <div className="max-w-xl"><Bubble text={preview} /></div>}
          </section>

          <section className="space-y-2">
            <h2 className="font-semibold text-slate-900">2. Quem recebe</h2>
            <div className="flex flex-wrap gap-2">
              <select value={who} onChange={e => setWho(e.target.value as Who)} className="h-9 rounded-lg border border-slate-200 px-2 text-sm bg-white">
                {(Object.keys(WHO_LABEL) as Who[]).map(w => <option key={w} value={w}>{WHO_LABEL[w]}</option>)}
              </select>
              {who === 'etapa' && (
                <select value={stage} onChange={e => setStage(e.target.value)} className="h-9 rounded-lg border border-slate-200 px-2 text-sm bg-white">
                  <option value="">Escolha a etapa</option>
                  {data!.stages.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
                </select>
              )}
              <select value={days} onChange={e => setDays(Number(e.target.value))} className="h-9 rounded-lg border border-slate-200 px-2 text-sm bg-white">
                {DAYS_OPTIONS.map(d => <option key={d} value={d}>falaram com você {DAYS_LABEL[d]}</option>)}
              </select>
            </div>
            {countError && <p className="text-sm text-rose-700">{countError}</p>}
            {!count && !countError && !(who === 'etapa' && !stage) && <p className="text-sm text-slate-500">Contando…</p>}
            {count && (
              <div className="text-sm text-slate-700 space-y-1">
                <p><strong>{count.total} pessoa(s)</strong> vão receber{count.total > 0 && ` · a Meta cobra até ${money(count.total * PRICE_PER_MESSAGE)}`}{count.total > perDay && ` · sai em ${Math.ceil(count.total / perDay)} dias`}.</p>
                {count.eligible > count.total && <p className="text-xs text-slate-500">Vão as {count.total} que falaram há menos tempo (máximo por disparo).</p>}
                {Object.values(count.excluded).some(n => n > 0) && (
                  <p className="text-xs text-slate-500">
                    Ficaram de fora: {(Object.keys(EXCLUDED_LABEL) as (keyof Excluded)[]).filter(k => count.excluded[k] > 0).map(k => `${count.excluded[k]} ${EXCLUDED_LABEL[k]}`).join(' · ')}.
                  </p>
                )}
                <p className="text-xs text-slate-500">Quem tem pedido fechado marcado por você: a IA não responde sozinha, a resposta aparece na conversa.</p>
              </div>
            )}
          </section>

          <section className="space-y-2">
            <h2 className="font-semibold text-slate-900">3. Enviar</h2>
            <label className="flex items-start gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} className="mt-1" />
              Essas pessoas aceitaram receber as minhas ofertas (regra do WhatsApp e da LGPD).
            </label>
            <div className="flex flex-wrap gap-2">
              <button disabled={!template || writing || !data!.ownerPhoneSet || !!busy} onClick={test} className={buttonClass.secondary}>
                <Send size={15} /> Testar no meu número
              </button>
              <button disabled={!template || writing || !usable(template) || !count?.total || !confirmed || !!busy} onClick={start} className={buttonClass.primary}>
                {busy === 'start' ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />} Enviar{count?.total ? ` para ${count.total} pessoa(s)` : ''}
              </button>
            </div>
            {!data!.ownerPhoneSet && <p className="text-xs text-slate-500">Para testar, cadastre o seu WhatsApp de avisos em Configurações.</p>}
          </section>
        </div>
      )}

      {history.length > 0 && (
        <div className="space-y-2">
          <h2 className="font-semibold text-slate-900">Últimos disparos</h2>
          {history.map(b => (
            <div key={b.id} className={cn(cardClass, 'p-3 space-y-2')}>
              <p className="text-sm text-slate-700">
                <span className={cn('text-xs border rounded-full px-2 py-0.5 mr-2', STATUS[b.status]?.className)}>{STATUS[b.status]?.text || b.status}</span>
                {when(b.createdAt)} · {b.preview.split('\n')[0].slice(0, 80)}
              </p>
              <Progress b={b} />
            </div>
          ))}
        </div>
      )}
    </PageShell>
  )
}
