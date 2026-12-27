'use client'
import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { AlertTriangle, BadgeCheck, Check, Clock, Loader2, RefreshCw, Send, ShieldCheck, X } from 'lucide-react'
import { cardClass, buttonClass } from '@/components/ui/page'
import { cn } from '@/lib/utils'
import { NOTICE_KINDS, NOTICE_LABEL, NOTICE_WHEN, type NoticeKind } from '@/services/delivery/notice-text'

interface Settings {
  companyName: string
  on: Record<NoticeKind, boolean>
  alertOwner: boolean
}
type TemplateState = 'aprovado' | 'em_analise' | 'recusado' | 'bloqueado' | 'nao_pedido' | 'desconhecido'
interface Template {
  name: string
  state: TemplateState
  category: string | null
  preview: string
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
  hasWebhook: boolean
  autoUpdate: boolean
  ownerPhoneSet: boolean
  official: { name: string; connected: boolean } | null
  templates: Record<NoticeKind, Template>
  recent: Recent[]
}

const when = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })

const NO_CONNECTION = 'Não consegui falar com o CRM agora. Confira a internet e tente de novo.'
const friendly = (err: unknown, fallback: string) =>
  err instanceof TypeError ? NO_CONNECTION : err instanceof Error && err.message ? err.message : fallback

const STATE: Record<TemplateState, { text: string; className: string }> = {
  aprovado: { text: 'Aprovada pela Meta', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  em_analise: { text: 'Em análise na Meta', className: 'bg-amber-50 text-amber-700 border-amber-200' },
  recusado: { text: 'Recusada pela Meta', className: 'bg-rose-50 text-rose-700 border-rose-200' },
  bloqueado: { text: 'Pausada pela Meta', className: 'bg-rose-50 text-rose-700 border-rose-200' },
  nao_pedido: { text: 'Ainda não pedida', className: 'bg-slate-50 text-slate-600 border-slate-200' },
  desconhecido: { text: 'Não consegui ver na Meta agora', className: 'bg-slate-50 text-slate-600 border-slate-200' },
}

function statusLine(r: Recent): { icon: React.ReactNode; text: string } {
  if (r.status === 'enviado') return { icon: <Check className="w-4 h-4 text-emerald-600" />, text: `Enviado ${r.sent_at ? when(r.sent_at) : ''}` }
  if (r.status === 'pendente') return { icon: <Clock className="w-4 h-4 text-amber-500" />, text: `Na fila: sai ${when(r.scheduled_for)}` }
  if (r.status === 'enviando') return { icon: <Loader2 className="w-4 h-4 animate-spin text-slate-400" />, text: 'Enviando' }
  if (r.status === 'falhou') return { icon: <AlertTriangle className="w-4 h-4 text-rose-500" />, text: 'Não saiu' }
  return { icon: <X className="w-4 h-4 text-slate-300" />, text: 'Não enviado' }
}

/** "Avisos de entrega": mensagens para a cliente pelo número oficial (todas começam desligadas). */
export default function DeliveryNoticesCard() {
  const [data, setData] = useState<Overview | null>(null)
  const [form, setForm] = useState<Settings | null>(null)
  const [dirty, setDirty] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [asking, setAsking] = useState(false)
  const [testing, setTesting] = useState<NoticeKind | null>(null)

  const load = useCallback(async (keepForm = false): Promise<boolean> => {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch('/api/delivery-notices', { cache: 'no-store' })
        if (res.ok) {
          const o: Overview = await res.json()
          setData(o)
          if (!keepForm) {
            setForm(o.settings)
            setDirty(false)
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

  const askApproval = async () => {
    setAsking(true)
    try {
      const res = await fetch('/api/delivery-notices/templates', { method: 'POST' })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(d.error || 'Não foi possível pedir a aprovação.')
      toast.success('Pedido enviado. A Meta costuma responder em alguns minutos (às vezes até 24 horas).')
    } catch (err) {
      toast.error(friendly(err, 'Não foi possível pedir a aprovação.'))
    } finally {
      setAsking(false)
      await load(true)
    }
  }

  const test = async (kind: NoticeKind) => {
    setTesting(kind)
    try {
      const res = await fetch('/api/delivery-notices/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(d.error || 'O teste não saiu.')
      toast.success(d.via === 'gratis'
        ? 'Teste enviado para o seu WhatsApp de avisos (mensagem comum, sem modelo pago).'
        : 'Teste enviado para o seu WhatsApp de avisos pelo modelo da Meta.')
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

  const tpls = data.templates
  const missing = NOTICE_KINDS.filter(k => tpls[k].state === 'nao_pedido')
  const warnings: string[] = []
  if (!data.hasWebhook) warnings.push('Primeiro ligue a Logzz (botão "Ligar à Logzz"). Os avisos dependem dela.')
  else if (!data.autoUpdate) warnings.push('Os avisos só saem com o "atualizar sozinho" da Logzz ligado. Ligue lá depois de conferir os primeiros avisos.')
  if (!data.official) warnings.push('Conecte o número oficial (API da Meta) na tela WhatsApp. Os avisos saem só por ele.')
  else if (!data.official.connected) warnings.push('O número oficial está desconectado. Os avisos esperam ele voltar (até 2 dias).')
  if (!data.ownerPhoneSet) warnings.push('Para testar e receber alertas, cadastre o seu WhatsApp de avisos em Configurações.')
  for (const k of NOTICE_KINDS) {
    if (tpls[k].category && tpls[k].category !== 'UTILITY') {
      warnings.push(`A Meta colocou a mensagem "${NOTICE_LABEL[k]}" como ${tpls[k].category === 'MARKETING' ? 'Marketing' : tpls[k].category}, não como Utilidade. Assim cada envio pago sai bem mais caro.`)
    }
    if (tpls[k].state === 'recusado') warnings.push(`A Meta recusou a mensagem "${NOTICE_LABEL[k]}". Ela fica desligada.`)
  }
  const canTest = !!data.official?.connected && data.ownerPhoneSet

  return (
    <div className={cn(cardClass, 'p-5 space-y-5')}>
      <div>
        <h2 className="font-semibold text-slate-900">Avisos de entrega para a cliente</h2>
        <p className="text-sm text-slate-500 mt-0.5">
          Mensagens automáticas para a cliente não perder a entrega. Saem pelo número oficial, só das 8h às 21h e no máximo 1 por dia para cada pedido (a de &quot;não conseguiu entregar&quot; pode sair no mesmo dia, porque é urgente). Nunca vão para quem pediu para não receber mensagens.
        </p>
      </div>

      <div className="flex gap-2 text-sm bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg px-3 py-2 max-w-3xl">
        <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
        <span>
          <b>Para gastar menos:</b> se a cliente falou com você nas últimas 24 horas, o aviso vai como <b>mensagem comum</b>, que entra nas 1.000 grátis do mês do seu número. Senão, sai pelo modelo aprovado da Meta, que ela cobra (centavos por mensagem, no cartão da sua conta da Meta).
        </span>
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
        <div>
          <span className="text-sm font-medium text-slate-700">Sai pelo número</span>
          <p className="mt-1 h-9 flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm text-slate-700">
            {data.official ? (
              <>
                <BadgeCheck className="w-4 h-4 text-emerald-600" /> {data.official.name}
                {!data.official.connected && <span className="text-rose-600">(desconectado)</span>}
              </>
            ) : (
              <span className="text-slate-400">Nenhum número oficial conectado</span>
            )}
          </p>
        </div>
        <label className="block">
          <span className="text-sm font-medium text-slate-700">Nome da empresa (aparece nas mensagens)</span>
          <input value={form.companyName} maxLength={60} placeholder="Ex.: RG Representações"
            onChange={e => change({ companyName: e.target.value })}
            className="mt-1 w-full h-9 rounded-lg border border-slate-200 px-3 text-sm" />
          <span className="block text-xs text-slate-500 mt-1">Vai junto no texto que a Meta aprova. Se mudar depois, as mensagens já aprovadas continuam com o nome antigo.</span>
        </label>
      </div>

      {data.official && missing.length > 0 && (
        <div className="rounded-lg border border-slate-200 p-3 space-y-2 max-w-3xl">
          <p className="text-sm text-slate-700">
            A Meta precisa aprovar o texto de cada mensagem antes de ela sair para quem não falou com você nas últimas 24 horas. É grátis pedir.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <button onClick={askApproval} disabled={asking || dirty || !form.companyName.trim()} className={buttonClass.primary}>
              {asking ? <Loader2 className="w-4 h-4 animate-spin" /> : <BadgeCheck className="w-4 h-4" />} Pedir aprovação à Meta
            </button>
            {dirty && <span className="text-xs text-amber-700">Salve antes de pedir a aprovação.</span>}
            {!dirty && !form.companyName.trim() && <span className="text-xs text-amber-700">Escreva e salve o nome da empresa primeiro.</span>}
          </div>
        </div>
      )}

      <div className="space-y-3">
        {NOTICE_KINDS.map(kind => {
          const t = tpls[kind]
          const st = STATE[t.state]
          const canTurnOn = t.state === 'aprovado'
          return (
            <div key={kind} className={cn('rounded-lg border p-3 space-y-2', form.on[kind] ? 'border-emerald-200 bg-emerald-50/40' : 'border-slate-200')}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" className="mt-0.5" checked={form.on[kind]} disabled={!form.on[kind] && !canTurnOn}
                    onChange={e => change({ on: { ...form.on, [kind]: e.target.checked } })} />
                  <span>
                    <span className="font-medium text-slate-800">{NOTICE_LABEL[kind]}</span>
                    <span className="block text-slate-500">{NOTICE_WHEN[kind]}</span>
                  </span>
                </label>
                <span className={cn('text-xs rounded-full border px-2 py-0.5', st.className)}>{st.text}</span>
              </div>
              <p className="rounded-lg bg-white border border-slate-200 px-3 py-2 text-sm text-slate-700 whitespace-pre-line">{t.preview}</p>
              {!canTurnOn && !form.on[kind] && (
                <p className="text-xs text-slate-500">Dá para ligar quando aparecer &quot;Aprovada pela Meta&quot;.</p>
              )}
              <button onClick={() => test(kind)} disabled={testing !== null || !canTest} className={buttonClass.secondary}>
                {testing === kind ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Testar no meu número
              </button>
            </div>
          )
        })}
        <p className="text-xs text-slate-500">O texto acima mostra dados de exemplo. Na hora de enviar, entram o nome, o produto, o valor e o dia do pedido de cada cliente.</p>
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
