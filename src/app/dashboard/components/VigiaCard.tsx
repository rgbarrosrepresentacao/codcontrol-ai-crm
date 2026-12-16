'use client'
import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { AlertTriangle, CheckCircle2, ChevronDown, Clock, Loader2, RefreshCw, Send, ShieldCheck, ShieldOff } from 'lucide-react'
import { cardClass, buttonClass } from '@/components/ui/page'
import { cn } from '@/lib/utils'
import type { AlertKind } from '@/services/watch/rules'

interface Settings {
  vigia_on: boolean
  summary_on: boolean
  summary_hour: number
  ad_alert_on: boolean
  ad_spend_limit: number
  ad_conversation_limit: number
  ask_owner_on: boolean
  socio_on?: boolean
  last_run_at: string | null
}
interface Overview {
  tableReady: boolean
  settings: Settings
  ownerPhone: string | null
  devices: number
  isAdmin: boolean
  hasAds: boolean
  hasSales: boolean
  open: { kind: AlertKind; title: string; detail: string | null; first_seen_at: string; alerted_at: string | null }[]
  recent: { kind: AlertKind; title: string; first_seen_at: string; alerted_at: string | null; resolved_at: string | null }[]
}
interface Form {
  vigiaOn: boolean
  summaryOn: boolean
  summaryHour: number
  adAlertOn: boolean
  adSpendLimit: string
  adConversationLimit: string
  askOwnerOn: boolean
  socioOn: boolean
}

const LABEL: Record<AlertKind, string> = {
  numero_desconectado: 'Número desconectado',
  meta_chave: 'Chave da Meta',
  meta_bloqueado: 'Número bloqueado',
  meta_qualidade: 'Qualidade do número',
  envio_falhando: 'Mensagens não saem',
  cliente_esperando: 'Cliente sem resposta',
  pedido_para_lancar: 'Pedido para lançar',
  entrega_sem_noticia: 'Entrega sem notícia',
  anuncios_sem_leitura: 'Gasto dos anúncios',
  openai_chave: 'IA parada',
  anuncio_sem_pedido: 'Anúncio sem pedido',
  servidor_whatsapp: 'Servidor do WhatsApp',
  fila_parada: 'Fila de mensagens',
  kiwify_recusado: 'Kiwify',
  cadastro_parado: 'Cadastro parado',
}

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })
const when = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })
const maskPhone = (phone: string) => {
  let d = phone.replace(/\D/g, '')
  if (d.startsWith('55') && d.length >= 12) d = d.slice(2)
  return d.length >= 8 ? `(${d.slice(0, 2)}) ****-${d.slice(-4)}` : phone
}

const NO_CONNECTION = 'Não consegui falar com o CRM agora. Confira a internet e tente de novo.'
const friendly = (err: unknown, fallback: string) =>
  err instanceof TypeError ? NO_CONNECTION : err instanceof Error && err.message ? err.message : fallback

const toForm = (s: Settings): Form => ({
  vigiaOn: s.vigia_on,
  summaryOn: s.summary_on,
  summaryHour: s.summary_hour,
  adAlertOn: s.ad_alert_on,
  adSpendLimit: String(s.ad_spend_limit),
  adConversationLimit: String(s.ad_conversation_limit),
  askOwnerOn: s.ask_owner_on !== false,
  socioOn: s.socio_on === true,
})

/** Página "Vigia e avisos": o CodControl avisa quando algo quebra e manda o resumo de ontem. */
export function VigiaCard({ standalone = false }: { standalone?: boolean }) {
  const [data, setData] = useState<Overview | null>(null)
  const [form, setForm] = useState<Form | null>(null)
  const [dirty, setDirty] = useState(false)
  const [open, setOpen] = useState(standalone)
  const [loadFailed, setLoadFailed] = useState(false)
  const [busy, setBusy] = useState<'salvar' | 'conferir' | 'resumo' | null>(null)

  const load = useCallback(async (keepForm = false): Promise<boolean> => {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch('/api/vigia', { cache: 'no-store' })
        if (res.ok) {
          const o: Overview = await res.json()
          setData(o)
          if (!keepForm) {
            setForm(toForm(o.settings))
            setDirty(false)
            const anyOn = o.settings.vigia_on || o.settings.summary_on || o.settings.ad_alert_on
            if (!anyOn) setOpen(true)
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

  const change = (patch: Partial<Form>) => {
    setForm(f => (f ? { ...f, ...patch } : f))
    setDirty(true)
  }

  const save = async () => {
    if (!form) return
    setBusy('salvar')
    try {
      const body = {
        vigiaOn: form.vigiaOn,
        summaryOn: form.summaryOn,
        summaryHour: form.summaryHour,
        adAlertOn: form.adAlertOn,
        adSpendLimit: Number(form.adSpendLimit.replace(',', '.')),
        adConversationLimit: Number(form.adConversationLimit),
        askOwnerOn: form.askOwnerOn,
        socioOn: form.socioOn,
      }
      const res = await fetch('/api/vigia', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(d.error || 'Não foi possível salvar.')
      toast.success(form.vigiaOn ? 'Salvo. O Vigia confere de 5 em 5 minutos.' : 'Salvo.')
      setDirty(false)
      await load(true)
    } catch (err) {
      toast.error(friendly(err, 'Não foi possível salvar.'))
    } finally {
      setBusy(null)
    }
  }

  const act = async (acao: 'conferir' | 'resumo') => {
    setBusy(acao)
    try {
      const res = await fetch('/api/vigia', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ acao }) })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(d.error || 'Não foi possível agora.')
      if (acao === 'conferir') {
        toast.success(d.alerts ? `Conferido: ${d.alerts} aviso(s) enviado(s).` : 'Conferido. Nada novo para avisar.')
      } else {
        toast.success(d.whatsapp ? 'Resumo enviado para o seu WhatsApp.' : 'Resumo enviado para o celular (o WhatsApp não saiu).')
      }
      await load(true)
    } catch (err) {
      toast.error(friendly(err, 'Não foi possível agora.'))
    } finally {
      setBusy(null)
    }
  }

  if (!data || !form) {
    return (
      <div className={cn(cardClass, 'p-5 text-sm text-slate-500 flex items-center gap-2')}>
        {loadFailed ? (
          <>
            <AlertTriangle className="w-4 h-4 text-amber-500" /> Não consegui carregar o Vigia.
            <button onClick={() => load()} className="underline text-slate-700">Tentar de novo</button>
          </>
        ) : (
          <><Loader2 className="w-4 h-4 animate-spin" /> Carregando o Vigia…</>
        )}
      </div>
    )
  }

  if (!data.tableReady) {
    return (
      <div className={cn(cardClass, 'p-5 text-sm text-slate-600 flex items-center gap-2')}>
        <ShieldOff className="w-4 h-4 text-slate-400" /> O Vigia ainda não foi ativado no banco de dados desta instalação.
      </div>
    )
  }

  const s = data.settings
  const anyOn = s.vigia_on || s.summary_on || s.ad_alert_on
  const problems = data.open
  const confirmed = problems.filter(p => p.alerted_at)
  const noDelivery = !data.ownerPhone && data.devices === 0

  return (
    <div className={cn(cardClass, 'p-5 space-y-4')}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className={cn('w-9 h-9 rounded-lg flex items-center justify-center border shrink-0',
            !anyOn ? 'bg-slate-50 border-slate-200' : confirmed.length ? 'bg-rose-50 border-rose-200' : 'bg-emerald-50 border-emerald-200')}>
            {!anyOn ? <ShieldOff className="w-4 h-4 text-slate-400" />
              : confirmed.length ? <AlertTriangle className="w-4 h-4 text-rose-600" />
                : <ShieldCheck className="w-4 h-4 text-emerald-600" />}
          </div>
          <div className="min-w-0">
            <h3 className="font-semibold text-[15px] text-slate-900">Vigia e Resumo diário</h3>
            <p className="text-sm text-slate-500">
              {!anyOn && 'Desligado. Ligue abaixo para o CodControl te avisar quando algo quebrar.'}
              {anyOn && !s.vigia_on && 'Vigia desligado.'}
              {s.vigia_on && confirmed.length === 0 && (
                s.last_run_at ? <>Tudo funcionando · conferido às {hhmm(s.last_run_at)}</> : 'A primeira conferência sai em até 5 minutos.'
              )}
              {s.vigia_on && confirmed.length > 0 && (
                <span className="text-rose-700 font-medium">
                  {confirmed.length === 1 ? '1 problema agora' : `${confirmed.length} problemas agora`}
                  {s.last_run_at && <span className="text-slate-500 font-normal"> · conferido às {hhmm(s.last_run_at)}</span>}
                </span>
              )}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {anyOn && (
            <button onClick={() => act('conferir')} disabled={busy !== null || dirty} className={buttonClass.secondary}>
              {busy === 'conferir' ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />} Conferir agora
            </button>
          )}
          {!standalone && (
            <button onClick={() => setOpen(o => !o)} className={buttonClass.secondary} aria-expanded={open}>
              Ajustes <ChevronDown className={cn('w-4 h-4 transition-transform', open && 'rotate-180')} />
            </button>
          )}
        </div>
      </div>

      {problems.length > 0 && (
        <ul className="space-y-1.5">
          {problems.map((p, i) => (
            <li key={i} className={cn('flex gap-2 text-sm rounded-lg px-3 py-2 border',
              p.alerted_at ? 'bg-rose-50 border-rose-200 text-rose-800' : 'bg-amber-50 border-amber-200 text-amber-800')}>
              {p.alerted_at ? <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /> : <Clock className="w-4 h-4 shrink-0 mt-0.5" />}
              <span className="min-w-0">
                <b>{LABEL[p.kind] || p.kind}:</b> {p.title}
                <span className="block text-xs opacity-80">
                  {p.alerted_at ? `Avisado às ${hhmm(p.alerted_at)}` : 'Confirmando antes de avisar'} · desde {when(p.first_seen_at)}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}

      {(open || standalone) && (
        <div className="space-y-4 border-t border-slate-100 pt-4">
          {noDelivery && (
            <p className="flex gap-2 text-sm bg-amber-50 border border-amber-200 text-amber-800 rounded-lg px-3 py-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              Cadastre o seu WhatsApp de avisos em Configurações (ou instale o app no celular). Sem isso os avisos não têm para onde ir.
            </p>
          )}

          <div className={cn('rounded-lg border p-3', form.vigiaOn ? 'border-emerald-200 bg-emerald-50/40' : 'border-slate-200')}>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-0.5" checked={form.vigiaOn} onChange={e => change({ vigiaOn: e.target.checked })} />
              <span>
                <span className="font-medium text-slate-800">Vigia: me avisar quando algo quebrar</span>
                <span className="block text-slate-500">
                  Número desconectado, chave da Meta recusada, número bloqueado, mensagens que não saem, cliente sem resposta da IA,
                  pedido esperando lançar na Logzz, entrega sem notícia, gasto dos anúncios sem leitura e IA parada por falta de saldo.
                  {data.isAdmin && ' Como administrador, também: servidor do WhatsApp, fila de mensagens, avisos da Kiwify e cadastros que não terminaram.'}
                </span>
                <span className="block text-xs text-slate-500 mt-1">
                  Cada problema é avisado uma vez só, e você recebe outro aviso quando ele resolver. Lembretes de trabalho (pedido, anúncio, cadastro) só das 8h às 21h.
                </span>
              </span>
            </label>
          </div>

          <div className={cn('rounded-lg border p-3', form.askOwnerOn ? 'border-emerald-200 bg-emerald-50/40' : 'border-slate-200')}>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-0.5" checked={form.askOwnerOn} onChange={e => change({ askOwnerOn: e.target.checked })} />
              <span>
                <span className="font-medium text-slate-800">Avisar quando a IA não souber responder</span>
                <span className="block text-slate-500">
                  Se a cliente perguntar algo que não está na ficha, pedir uma foto que não está cadastrada ou fizer um pedido especial, a IA diz que vai
                  perguntar para a equipe, continua vendendo e você recebe a pergunta com o link da conversa. Coloque a resposta na ficha do produto e a IA passa a saber.
                </span>
                <span className="block text-xs text-slate-500 mt-1">
                  No máximo 1 aviso por cliente a cada 2 horas. Se a cliente estiver irritada ou reclamando, a IA chama você e para de responder nessa conversa (isso acontece mesmo com esta opção desligada).
                </span>
              </span>
            </label>
          </div>

          <div className={cn('rounded-lg border p-3', form.socioOn ? 'border-emerald-200 bg-emerald-50/40' : 'border-slate-200')}>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-0.5" checked={form.socioOn} onChange={e => change({ socioOn: e.target.checked })} />
              <span>
                <span className="font-medium text-slate-800">Sócio no WhatsApp</span>
                <span className="block text-slate-500">
                  Mande mensagem (texto ou áudio) do seu WhatsApp de avisos{data.ownerPhone ? ` (${maskPhone(data.ownerPhone)})` : ''} para o número da sua IA e quem responde é o Sócio:
                  vendas do dia, quem está esperando resposta, pedidos, anúncios e o que a cliente falou. Para pausar a IA numa conversa, mudar um pedido,
                  mandar mensagem para uma cliente ou ligar/desligar a IA, ele explica o que vai fazer e só faz depois do seu &quot;OK&quot;.
                </span>
                <span className="block text-xs text-slate-500 mt-1">
                  Mande &quot;ajuda&quot; para ver os exemplos. Com ele ligado, o seu número de avisos fala com o Sócio, não com a IA vendedora (para testar como cliente, use outro celular ou desligue aqui).
                  Usa os créditos de IA da conta (poucos centavos por pergunta).
                </span>
                {!data.ownerPhone && <span className="block text-xs text-amber-700 mt-1">Cadastre o seu WhatsApp de avisos em Configurações para usar o Sócio.</span>}
              </span>
            </label>
          </div>

          <div className={cn('rounded-lg border p-3', form.summaryOn ? 'border-emerald-200 bg-emerald-50/40' : 'border-slate-200')}>
            <div className="flex flex-wrap items-start gap-2 text-sm">
              <input id="vigia-resumo" type="checkbox" className="mt-0.5" checked={form.summaryOn} onChange={e => change({ summaryOn: e.target.checked })} />
              <label htmlFor="vigia-resumo" className="flex-1 min-w-[220px]">
                <span className="font-medium text-slate-800">Resumo diário no WhatsApp</span>
                <span className="block text-slate-500">
                  Conversas, pedidos, gasto e lucro dos anúncios, o que a Logzz entregou ontem e o que você precisa fazer hoje.
                </span>
              </label>
              <label className="flex items-center gap-2 text-slate-600">
                às
                <select value={form.summaryHour} onChange={e => change({ summaryHour: Number(e.target.value) })}
                  className="h-9 rounded-lg border border-slate-200 px-2 text-sm bg-white">
                  {[6, 7, 8, 9, 10, 11, 12].map(h => <option key={h} value={h}>{h}h</option>)}
                </select>
              </label>
            </div>
          </div>

          <div className={cn('rounded-lg border p-3 space-y-2', form.adAlertOn ? 'border-emerald-200 bg-emerald-50/40' : 'border-slate-200')}>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-0.5" checked={form.adAlertOn} disabled={!data.hasSales && !form.adAlertOn}
                onChange={e => change({ adAlertOn: e.target.checked })} />
              <span>
                <span className="font-medium text-slate-800">Alerta de anúncio gastando sem pedido</span>
                <span className="block text-slate-500">
                  Conta desde o último pedido de cada anúncio. Só avisa: o CodControl não pausa nada sozinho.
                  {!data.hasAds && ' Precisa da conta de anúncios ligada em Lucro por anúncio.'}
                </span>
                {!data.hasSales && (
                  <span className="block text-xs text-amber-700 mt-1">
                    Ainda não serve para a sua conta: ele conta os pedidos registrados no CRM, e a sua conta ainda não tem nenhum.
                    Quem vende por link (produto digital, por exemplo) ainda não gera pedido aqui. Assim que tiver pedidos, dá para ligar.
                  </span>
                )}
              </span>
            </label>
            <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600 pl-6">
              Avisar quando gastar R$
              <input value={form.adSpendLimit} inputMode="decimal" onChange={e => change({ adSpendLimit: e.target.value })}
                className="w-20 h-9 rounded-lg border border-slate-200 px-2 text-sm" aria-label="Limite de gasto em reais" />
              ou trouxer
              <input value={form.adConversationLimit} inputMode="numeric" onChange={e => change({ adConversationLimit: e.target.value })}
                className="w-16 h-9 rounded-lg border border-slate-200 px-2 text-sm" aria-label="Limite de conversas" />
              conversas sem nenhum pedido.
            </div>
          </div>

          <p className="text-xs text-slate-500">
            Os avisos vão para {data.ownerPhone ? <>o WhatsApp <b>{maskPhone(data.ownerPhone)}</b></> : 'o WhatsApp de avisos (não cadastrado)'}
            {' '}e para {data.devices === 1 ? '1 celular com o app' : `${data.devices} celulares com o app`}. Saem pelo seu número do QR Code; se ele cair, pelo número oficial.
          </p>

          <div className="flex flex-wrap items-center gap-3">
            <button onClick={save} disabled={busy !== null || !dirty} className={buttonClass.primary}>
              {busy === 'salvar' && <Loader2 className="w-4 h-4 animate-spin" />} Salvar
            </button>
            <button onClick={() => act('resumo')} disabled={busy !== null || noDelivery} className={buttonClass.secondary}>
              {busy === 'resumo' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Mandar o resumo agora
            </button>
            {dirty && <span className="text-xs text-amber-700">Você tem mudanças que ainda não foram salvas.</span>}
          </div>

          <div>
            <p className="text-sm font-medium text-slate-700">Últimos avisos</p>
            {data.recent.length === 0 ? (
              <p className="text-sm text-slate-400 mt-1">Nenhum aviso ainda.</p>
            ) : (
              <ul className="mt-2 divide-y divide-slate-100 border border-slate-100 rounded-lg">
                {data.recent.map((r, i) => (
                  <li key={i} className="px-3 py-2 text-sm flex gap-3">
                    <span className="shrink-0 mt-0.5">
                      {r.resolved_at ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <AlertTriangle className="w-4 h-4 text-rose-500" />}
                    </span>
                    <span className="min-w-0">
                      <span className="font-medium text-slate-800">{LABEL[r.kind] || r.kind}</span>
                      <span className="text-slate-500"> · {r.title}</span>
                      <span className="block text-slate-500">
                        {r.alerted_at ? `Avisado ${when(r.alerted_at)}` : ''}
                        {r.resolved_at ? ` · resolvido ${when(r.resolved_at)}` : ' · ainda aberto'}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
