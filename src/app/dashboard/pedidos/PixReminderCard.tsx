'use client'
import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { AlertTriangle, BadgeCheck, Check, Clock, Loader2, RefreshCw, Send, ShieldCheck, X } from 'lucide-react'
import { cardClass, buttonClass } from '@/components/ui/page'
import { cn } from '@/lib/utils'
import { DELAY_LABEL, DELAY_OPTIONS, type ReminderDelay } from '@/services/payments/reminder-text'

interface Settings { enabled: boolean; delayMinutes: ReminderDelay; companyName: string }
type TemplateState = 'aprovado' | 'em_analise' | 'recusado' | 'bloqueado' | 'nao_pedido' | 'desconhecido'
interface Recent { status: string; detail: string | null; scheduled_for: string; sent_at: string | null; cliente: string; produto: string | null }
interface Overview {
  tableReady: boolean
  settings: Settings
  hasPaymentLink: boolean
  ownerPhoneSet: boolean
  official: { name: string; connected: boolean } | null
  template: { state: TemplateState; category: string | null; preview: string }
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
  if (r.status === 'pendente') return { icon: <Clock className="w-4 h-4 text-amber-500" />, text: `Na fila: sai ${when(r.scheduled_for)} se não pagar antes` }
  if (r.status === 'enviando') return { icon: <Loader2 className="w-4 h-4 animate-spin text-slate-400" />, text: 'Enviando' }
  if (r.status === 'falhou') return { icon: <AlertTriangle className="w-4 h-4 text-rose-500" />, text: 'Não saiu' }
  return { icon: <X className="w-4 h-4 text-slate-300" />, text: 'Não enviado' }
}

/** "Lembrete de Pix": mensagem para quem gerou o Pix/boleto e não pagou (começa desligado). */
export default function PixReminderCard() {
  const [data, setData] = useState<Overview | null>(null)
  const [form, setForm] = useState<Settings | null>(null)
  const [dirty, setDirty] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [asking, setAsking] = useState(false)
  const [testing, setTesting] = useState(false)

  const load = useCallback(async (keepForm = false): Promise<boolean> => {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch('/api/payment-reminders', { cache: 'no-store' })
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
      const res = await fetch('/api/payment-reminders', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(d.error || 'Não foi possível salvar.')
      toast.success(form.enabled ? 'Lembrete de Pix salvo e ligado.' : 'Lembrete de Pix salvo.')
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
      const res = await fetch('/api/payment-reminders/template', { method: 'POST' })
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

  const test = async () => {
    setTesting(true)
    try {
      const res = await fetch('/api/payment-reminders/test', { method: 'POST' })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(d.error || 'O teste não saiu.')
      toast.success(d.via === 'gratis'
        ? 'Teste enviado para o seu WhatsApp de avisos (mensagem comum, sem modelo pago).'
        : 'Teste enviado para o seu WhatsApp de avisos pelo modelo da Meta.')
    } catch (err) {
      toast.error(friendly(err, 'O teste não saiu.'))
    } finally {
      setTesting(false)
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

  if (!data.tableReady) {
    return <div className={cn(cardClass, 'p-5 text-sm text-slate-600')}>O lembrete de Pix ainda não foi ativado no banco de dados desta instalação.</div>
  }

  const t = data.template
  const st = STATE[t.state]
  const warnings: string[] = []
  if (!data.hasPaymentLink) warnings.push('Primeiro ligue a sua plataforma de pagamento (botão "Ligar à plataforma de pagamento"). É ela que avisa quando um Pix é gerado.')
  if (!data.official) warnings.push('Conecte o número oficial (API da Meta) na tela WhatsApp. O lembrete sai só por ele.')
  else if (!data.official.connected) warnings.push('O número oficial está desconectado. O lembrete espera ele voltar (até 1 dia).')
  if (t.category && t.category !== 'UTILITY') warnings.push(`A Meta colocou a mensagem como ${t.category === 'MARKETING' ? 'Marketing' : t.category}, não como Utilidade. Assim cada envio pago sai bem mais caro.`)
  if (t.state === 'recusado') warnings.push('A Meta recusou a mensagem. Sem ela, o lembrete só sai para quem falou com você nas últimas 24 horas.')
  if (!data.ownerPhoneSet) warnings.push('Para testar, cadastre o seu WhatsApp de avisos em Configurações.')
  const canTest = !!data.official?.connected && data.ownerPhoneSet

  return (
    <div className={cn(cardClass, 'p-5 space-y-5')}>
      <div>
        <h2 className="font-semibold text-slate-900">Lembrete de Pix não pago</h2>
        <p className="text-sm text-slate-500 mt-0.5">
          Quando a cliente gera o Pix ou o boleto e não paga, o CRM manda uma mensagem pelo número oficial com o link de pagamento. Se ela pagar antes, não sai nada.
          Só das 8h às 21h, 1 vez por compra, e nunca para quem pediu para não receber mensagens. Se a cliente responder, a IA atende.
        </p>
      </div>

      <div className="flex gap-2 text-sm bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg px-3 py-2 max-w-3xl">
        <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
        <span>
          <b>Quanto custa:</b> se ela falou com você nas últimas 24 horas, vai como mensagem comum (entra nas 1.000 grátis do mês do seu número). Senão, sai pelo modelo aprovado da Meta, que ela cobra (centavos por mensagem, no cartão da sua conta da Meta).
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
        <label className="block">
          <span className="text-sm font-medium text-slate-700">Quando mandar</span>
          <select value={form.delayMinutes} onChange={e => change({ delayMinutes: Number(e.target.value) as ReminderDelay })}
            className="mt-1 w-full h-9 rounded-lg border border-slate-200 px-2 text-sm bg-white">
            {DELAY_OPTIONS.map(m => <option key={m} value={m}>{DELAY_LABEL[m]}{m === 30 ? ' (recomendado)' : ''}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="text-sm font-medium text-slate-700">Nome da empresa (aparece na mensagem)</span>
          <input value={form.companyName} maxLength={60} placeholder="Ex.: Doces da Ana"
            onChange={e => change({ companyName: e.target.value })}
            className="mt-1 w-full h-9 rounded-lg border border-slate-200 px-3 text-sm" />
          <span className="block text-xs text-slate-500 mt-1">Vai junto no texto que a Meta aprova. Se mudar depois, a mensagem já aprovada continua com o nome antigo.</span>
        </label>
      </div>

      <div className="rounded-lg border border-slate-200 p-3 space-y-2 max-w-3xl">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-medium text-slate-800">A mensagem</p>
          <span className={cn('text-xs rounded-full border px-2 py-0.5', st.className)}>{st.text}</span>
        </div>
        <p className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-sm text-slate-700 whitespace-pre-line">{t.preview}</p>
        <p className="text-xs text-slate-500">Exemplo. Na hora de enviar entram o nome, o produto, o valor e o link da compra de cada cliente. O link vem da ficha do produto (Produtos → venda por link).</p>
        <div className="flex flex-wrap items-center gap-2">
          {data.official && t.state === 'nao_pedido' && (
            <button onClick={askApproval} disabled={asking || dirty || !form.companyName.trim()} className={buttonClass.primary}>
              {asking ? <Loader2 className="w-4 h-4 animate-spin" /> : <BadgeCheck className="w-4 h-4" />} Pedir aprovação à Meta
            </button>
          )}
          <button onClick={test} disabled={testing || !canTest} className={buttonClass.secondary}>
            {testing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Testar no meu número
          </button>
          {t.state === 'nao_pedido' && data.official && (
            <span className="text-xs text-slate-500">Sem a aprovação, o lembrete só sai para quem falou com você nas últimas 24 horas.</span>
          )}
        </div>
      </div>

      <label className="flex items-start gap-2 text-sm text-slate-700">
        <input type="checkbox" className="mt-0.5" checked={form.enabled} onChange={e => change({ enabled: e.target.checked })} />
        <span className="font-medium">Ligar o lembrete de Pix não pago</span>
      </label>

      <div className="flex flex-wrap items-center gap-3">
        <button onClick={save} disabled={saving || !dirty} className={buttonClass.primary}>
          {saving && <Loader2 className="w-4 h-4 animate-spin" />} Salvar
        </button>
        {dirty && <span className="text-xs text-amber-700">Você tem mudanças que ainda não foram salvas.</span>}
      </div>

      <div>
        <div className="flex items-center justify-between">
          <p className="text-sm font-medium text-slate-700">Últimos lembretes</p>
          <button onClick={async () => { if (!(await load(true))) toast.error('Não consegui atualizar agora.') }} className={buttonClass.secondary}>
            <RefreshCw className="w-4 h-4" /> Atualizar
          </button>
        </div>
        {data.recent.length === 0 ? (
          <p className="text-sm text-slate-400 mt-2">Nenhum lembrete ainda.</p>
        ) : (
          <ul className="mt-2 divide-y divide-slate-100 border border-slate-100 rounded-lg">
            {data.recent.map((r, i) => {
              const s = statusLine(r)
              return (
                <li key={i} className="px-3 py-2 text-sm flex gap-3">
                  <span className="shrink-0 mt-0.5">{s.icon}</span>
                  <span className="min-w-0">
                    <span className="font-medium text-slate-800">{r.cliente}</span>
                    <span className="text-slate-500">{r.produto ? ` · ${r.produto}` : ''}</span>
                    <span className="block text-slate-500">{s.text}{r.detail ? ` — ${r.detail}` : ''}</span>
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
