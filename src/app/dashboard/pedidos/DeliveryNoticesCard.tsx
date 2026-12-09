'use client'
import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { AlertTriangle, Check, Clock, Loader2, RefreshCw, RotateCcw, Send, X } from 'lucide-react'
import { cardClass, buttonClass } from '@/components/ui/page'
import { cn } from '@/lib/utils'
import { MAX_NOTICE_TEXT, NOTICE_KINDS, NOTICE_LABEL, NOTICE_PLACEHOLDERS, NOTICE_WHEN, formatPhoneBr, type NoticeKind } from '@/services/delivery/notice-text'

interface Settings {
  supportInstanceId: string | null
  companyName: string
  on: Record<NoticeKind, boolean>
  alertOwner: boolean
  texts: Record<NoticeKind, string>
  supportPhone: string | null
  salesPhone: string | null
}
interface Recent {
  kind: NoticeKind
  ref: string
  status: string
  detail: string | null
  scheduled_for: string
  sent_at: string | null
  created_at: string
  cliente: string
  produto: string | null
}
interface Overview {
  settings: Settings
  defaults: Record<NoticeKind, string>
  hasWebhook: boolean
  autoUpdate: boolean
  ownerPhoneSet: boolean
  instances: { id: string; name: string; phone: string | null; provider: string | null; connected: boolean }[]
  /** Números lidos do WhatsApp conectado (só quando ainda não foram salvos). */
  suggested?: { supportPhone: string | null; salesPhone: string | null }
  recent: Recent[]
}

const when = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })

const NO_CONNECTION = 'Não consegui falar com o CRM agora. Confira a internet e tente de novo.'
const friendly = (err: unknown, fallback: string) =>
  err instanceof TypeError ? NO_CONNECTION : err instanceof Error && err.message ? err.message : fallback

/** Texto vazio no banco = texto padrão (a tela sempre mostra o texto que vai sair). Número vazio = o lido do WhatsApp. */
function toForm(o: Overview): Settings {
  const texts = { ...o.settings.texts }
  for (const k of NOTICE_KINDS) texts[k] = texts[k]?.trim() || o.defaults[k]
  return {
    ...o.settings,
    texts,
    supportPhone: formatPhoneBr(o.settings.supportPhone || o.suggested?.supportPhone) || null,
    salesPhone: formatPhoneBr(o.settings.salesPhone || o.suggested?.salesPhone) || null,
  }
}

function statusLine(r: Recent): { icon: React.ReactNode; text: string } {
  if (r.status === 'enviado') return { icon: <Check className="w-4 h-4 text-emerald-600" />, text: `Enviado ${r.sent_at ? when(r.sent_at) : ''}` }
  if (r.status === 'pendente') return { icon: <Clock className="w-4 h-4 text-amber-500" />, text: `Na fila: sai ${when(r.scheduled_for)}` }
  if (r.status === 'enviando') return { icon: <Loader2 className="w-4 h-4 animate-spin text-slate-400" />, text: 'Enviando' }
  if (r.status === 'falhou') return { icon: <AlertTriangle className="w-4 h-4 text-rose-500" />, text: 'Não saiu' }
  return { icon: <X className="w-4 h-4 text-slate-300" />, text: 'Não enviado' }
}

/** "Avisos de entrega": mensagens para a cliente pelo número de suporte (todas começam desligadas). */
export default function DeliveryNoticesCard() {
  const [data, setData] = useState<Overview | null>(null)
  const [form, setForm] = useState<Settings | null>(null)
  const [dirty, setDirty] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState<NoticeKind | null>(null)

  const load = useCallback(async (keepForm = false): Promise<boolean> => {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch('/api/delivery-notices', { cache: 'no-store' })
        if (res.ok) {
          const o: Overview = await res.json()
          setData(o)
          if (!keepForm) {
            setForm(toForm(o))
            // Número lido do WhatsApp e ainda não salvo: o botão Salvar fica disponível.
            setDirty((!o.settings.supportPhone && !!o.suggested?.supportPhone) || (!o.settings.salesPhone && !!o.suggested?.salesPhone))
          }
          setLoadFailed(false)
          return true
        }
      } catch { /* conexão falhou: tenta de novo */ }
      if (attempt === 0) await new Promise(r => setTimeout(r, 800))
    }
    setLoadFailed(true)
    return false
  }, [])
  useEffect(() => { load() }, [load])

  const change = (patch: Partial<Settings>) => {
    setForm(f => (f ? { ...f, ...patch } : f))
    setDirty(true)
  }

  const save = async () => {
    if (!form) return
    setSaving(true)
    try {
      const res = await fetch('/api/delivery-notices', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(d.error || 'Não foi possível salvar.')
      toast.success('Avisos de entrega salvos.')
      setDirty(false)
      await load(true)
    } catch (err) {
      toast.error(friendly(err, 'Não foi possível salvar.'))
    } finally {
      setSaving(false)
    }
  }

  const test = async (kind: NoticeKind) => {
    if (!form?.supportInstanceId) return toast.error('Escolha o número de suporte primeiro.')
    setTesting(kind)
    try {
      const res = await fetch('/api/delivery-notices/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, text: form.texts[kind], companyName: form.companyName, instanceId: form.supportInstanceId }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(d.error || 'O teste não saiu.')
      toast.success('Teste enviado para o seu WhatsApp de avisos.')
    } catch (err) {
      toast.error(friendly(err, 'O teste não saiu.'))
    } finally {
      setTesting(null)
    }
  }

  if (!data || !form) {
    return (
      <div className={cn(cardClass, 'p-5 flex flex-col items-center gap-3 text-center')}>
        {loadFailed ? (
          <>
            <p className="text-sm text-slate-600">{NO_CONNECTION}</p>
            <button onClick={() => { setLoadFailed(false); load() }} className={buttonClass.secondary}>
              <RefreshCw className="w-4 h-4" /> Tentar de novo
            </button>
          </>
        ) : (
          <Loader2 className="w-5 h-5 animate-spin text-slate-400" />
        )}
      </div>
    )
  }

  const evolution = data.instances.filter(i => i.provider !== 'META')
  const chosen = data.instances.find(i => i.id === form.supportInstanceId) || null
  const warnings: string[] = []
  if (!data.hasWebhook) warnings.push('Primeiro ligue a Logzz (botão "Ligar à Logzz"). Os avisos dependem dela.')
  else if (!data.autoUpdate) warnings.push('Os avisos só saem com o "atualizar sozinho" da Logzz ligado. Ligue lá depois de conferir os primeiros avisos.')
  if (chosen && !chosen.connected) warnings.push('O número de suporte está desconectado. Os avisos esperam ele voltar (até 2 dias).')
  if (!data.ownerPhoneSet) warnings.push('Para testar e receber alertas, cadastre o seu WhatsApp de avisos em Configurações.')

  return (
    <div className={cn(cardClass, 'p-5 space-y-5')}>
      <div>
        <h2 className="font-semibold text-slate-900">Avisos de entrega para a cliente</h2>
        <p className="text-sm text-slate-500 mt-0.5">
          Mensagens automáticas para a cliente não perder a entrega. Saem pelo número de suporte, só das 8h às 21h e no máximo 1 por dia para cada pedido (a de &quot;não conseguiu entregar&quot; pode sair no mesmo dia, porque é urgente). Nunca vão para quem pediu para não receber mensagens.
        </p>
      </div>

      {warnings.length > 0 && (
        <ul className="space-y-1.5">
          {warnings.map(w => (
            <li key={w} className="flex gap-2 text-sm bg-amber-50 border border-amber-200 text-amber-800 rounded-lg px-3 py-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /> {w}
            </li>
          ))}
        </ul>
      )}

      <div className="grid sm:grid-cols-2 gap-4 max-w-3xl">
        <label className="block">
          <span className="text-sm font-medium text-slate-700">Número de suporte</span>
          <select value={form.supportInstanceId || ''} onChange={e => change({ supportInstanceId: e.target.value || null })}
            className="mt-1 w-full h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm">
            <option value="">Escolha…</option>
            {evolution.map(i => (
              <option key={i.id} value={i.id}>
                {i.name}{i.phone ? ` · ${i.phone}` : ''}{i.connected ? '' : ' (desconectado)'}
              </option>
            ))}
          </select>
          {evolution.length === 0 && <span className="block text-xs text-slate-400 mt-1">Nenhum número da Evolution cadastrado.</span>}
          <span className="block text-xs text-slate-500 mt-1">
            Depois de salvar, a IA deste número vira <b>suporte</b>: responde sobre o pedido e a entrega, não vende e passa o WhatsApp de vendas para quem quer comprar. A IA dele precisa estar ligada.
          </span>
        </label>
        <label className="block">
          <span className="text-sm font-medium text-slate-700">Nome da empresa (aparece nas mensagens)</span>
          <input value={form.companyName} maxLength={60} placeholder="Ex.: RG Representações"
            onChange={e => change({ companyName: e.target.value })}
            className="mt-1 w-full h-9 rounded-lg border border-slate-200 px-3 text-sm" />
        </label>
        <label className="block">
          <span className="text-sm font-medium text-slate-700">WhatsApp do suporte (com DDD)</span>
          <input value={form.supportPhone || ''} maxLength={30} inputMode="tel" placeholder="Ex.: (11) 91234-5678"
            onChange={e => change({ supportPhone: e.target.value })}
            className="mt-1 w-full h-9 rounded-lg border border-slate-200 px-3 text-sm" />
          <span className="block text-xs text-slate-500 mt-1">Com algum aviso ligado, a vendedora passa este número para a cliente quando confirma o pedido.</span>
        </label>
        <label className="block">
          <span className="text-sm font-medium text-slate-700">WhatsApp de vendas (com DDD)</span>
          <input value={form.salesPhone || ''} maxLength={30} inputMode="tel" placeholder="Ex.: (11) 91234-5678"
            onChange={e => change({ salesPhone: e.target.value })}
            className="mt-1 w-full h-9 rounded-lg border border-slate-200 px-3 text-sm" />
          <span className="block text-xs text-slate-500 mt-1">O suporte passa este número para quem quer comprar de novo ou tirar dúvida do produto.</span>
        </label>
      </div>

      <div className="space-y-3">
        <p className="text-xs text-slate-500">
          Palavras que viram os dados do pedido: {NOTICE_PLACEHOLDERS.map(p => <code key={p} className="mx-0.5 px-1 rounded bg-slate-100 text-slate-700">{p}</code>)}
        </p>
        {NOTICE_KINDS.map(kind => (
          <div key={kind} className={cn('rounded-lg border p-3 space-y-2', form.on[kind] ? 'border-emerald-200 bg-emerald-50/40' : 'border-slate-200')}>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-0.5" checked={form.on[kind]} onChange={e => change({ on: { ...form.on, [kind]: e.target.checked } })} />
              <span>
                <span className="font-medium text-slate-800">{NOTICE_LABEL[kind]}</span>
                <span className="block text-slate-500">{NOTICE_WHEN[kind]}</span>
              </span>
            </label>
            <textarea value={form.texts[kind]} rows={3} maxLength={MAX_NOTICE_TEXT}
              onChange={e => change({ texts: { ...form.texts, [kind]: e.target.value } })}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm" />
            <div className="flex flex-wrap gap-2">
              <button onClick={() => test(kind)} disabled={testing !== null || !form.supportInstanceId} className={buttonClass.secondary}>
                {testing === kind ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Testar no meu número
              </button>
              {form.texts[kind].trim() !== data.defaults[kind] && (
                <button onClick={() => change({ texts: { ...form.texts, [kind]: data.defaults[kind] } })} className={buttonClass.secondary}>
                  <RotateCcw className="w-4 h-4" /> Voltar ao texto padrão
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      <label className="flex items-start gap-2 text-sm text-slate-700">
        <input type="checkbox" className="mt-0.5" checked={form.alertOwner} onChange={e => change({ alertOwner: e.target.checked })} />
        <span>Me avisar no WhatsApp quando uma entrega não der certo (com o nome e o telefone da cliente).</span>
      </label>

      <div className="flex flex-wrap items-center gap-3">
        <button onClick={save} disabled={saving || !dirty} className={buttonClass.primary}>
          {saving && <Loader2 className="w-4 h-4 animate-spin" />} Salvar
        </button>
        {dirty && <span className="text-xs text-amber-700">Você tem mudanças que ainda não foram salvas.</span>}
      </div>

      <div>
        <div className="flex items-center justify-between">
          <p className="text-sm font-medium text-slate-700">Últimos avisos</p>
          <button onClick={async () => { if (!(await load(true))) toast.error('Não consegui atualizar agora.') }} className={buttonClass.secondary}>
            <RefreshCw className="w-4 h-4" /> Atualizar
          </button>
        </div>
        {data.recent.length === 0 ? (
          <p className="text-sm text-slate-400 mt-2">Nenhum aviso ainda.</p>
        ) : (
          <ul className="mt-2 divide-y divide-slate-100 border border-slate-100 rounded-lg">
            {data.recent.map((r, i) => {
              const st = statusLine(r)
              return (
                <li key={i} className="px-3 py-2 text-sm flex gap-3">
                  <span className="shrink-0 mt-0.5">{st.icon}</span>
                  <span className="min-w-0">
                    <span className="font-medium text-slate-800">{NOTICE_LABEL[r.kind]}</span>
                    <span className="text-slate-500"> · {r.cliente}{r.produto ? ` · ${r.produto}` : ''}</span>
                    <span className="block text-slate-500">{st.text}{r.detail ? ` — ${r.detail}` : ''}</span>
                  </span>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}
