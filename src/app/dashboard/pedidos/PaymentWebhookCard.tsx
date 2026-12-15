'use client'
import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Copy, Loader2, RefreshCw, Link2, CheckCircle2, Clock, XCircle, Info } from 'lucide-react'
import { cardClass, buttonClass } from '@/components/ui/page'
import { cn } from '@/lib/utils'
import { formatBRL } from '@/services/whatsapp/product-sheet'
import { KIND_LABEL, PLATFORM_LABEL, type PayKind, type PayPlatform } from '@/services/payments/parse'

interface RecentEvent {
  platform: PayPlatform
  kind: PayKind
  raw_event: string | null
  buyer_name: string | null
  product: string | null
  amount: number | null
  result: string | null
  received_at: string
}
interface Overview { tableReady: boolean; url: string | null; lastReceivedAt: string | null; recent: RecentEvent[] }

const when = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })

const NO_CONNECTION = 'Não consegui falar com o CRM agora. Confira a internet e tente de novo.'
const friendly = (err: unknown, fallback: string) =>
  err instanceof TypeError ? NO_CONNECTION : err instanceof Error && err.message ? err.message : fallback
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))

/** Onde colar o link em cada plataforma (o caminho pode mudar um pouco com o tempo). */
const WHERE: { name: string; steps: string }[] = [
  { name: 'Kiwify', steps: 'Apps → Webhooks → Criar webhook. Cole o link, escolha os produtos e marque: compra aprovada, Pix gerado, boleto gerado, compra recusada, reembolso e chargeback.' },
  { name: 'Hotmart', steps: 'Ferramentas → Webhook (API e notificações) → Cadastrar. Escolha a versão 2.0.0, cole o link e marque os eventos de compra.' },
  { name: 'Cakto', steps: 'Integrações → Webhooks → Adicionar. Cole o link e marque: compra aprovada, Pix gerado, boleto gerado, compra recusada, reembolso e chargeback.' },
  { name: 'Eduzz', steps: 'Avançado → Webhooks → Novo webhook, tipo Fatura. Cole o link.' },
  { name: 'Ticto', steps: 'TicTools → Integrações → Webhook. Escolha a versão 2.0 e o formato JSON, e cole o link.' },
]

function kindIcon(k: PayKind) {
  if (k === 'pago') return <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
  if (k === 'aguardando') return <Clock className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
  if (k === 'cancelado' || k === 'recusado' || k === 'expirado') return <XCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
  return <Info className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
}

/** Pedidos → "Ligar à plataforma de pagamento": a venda paga pelo link aparece no CRM sozinha. */
export default function PaymentWebhookCard({ onChanged }: { onChanged: () => void }) {
  const [info, setInfo] = useState<Overview | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async (): Promise<boolean> => {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch('/api/pagamentos', { cache: 'no-store' })
        if (res.ok) {
          setInfo(await res.json())
          setLoadFailed(false)
          return true
        }
      } catch { /* conexão falhou: tenta de novo */ }
      if (attempt === 0) await wait(800)
    }
    setLoadFailed(true)
    return false
  }, [])
  useEffect(() => { load() }, [load])

  const refresh = async () => {
    if (await load()) onChanged()
    else toast.error('Não consegui atualizar agora. Tente de novo.')
  }

  const create = async (rotate: boolean) => {
    if (rotate && !confirm('Gerar um link novo? O antigo para de funcionar e você vai precisar colar o novo em todas as plataformas.')) return
    setBusy(true)
    try {
      const res = await fetch('/api/pagamentos', { method: 'POST' })
      const d = await res.json().catch(() => ({}))
      if (!res.ok || !d.url) throw new Error(d.error || 'Não foi possível criar o link.')
      setInfo(prev => ({ tableReady: true, url: d.url, lastReceivedAt: prev?.lastReceivedAt ?? null, recent: prev?.recent ?? [] }))
      toast.success(rotate ? 'Link novo criado. Troque nas plataformas.' : 'Link criado. Agora cole na sua plataforma.')
    } catch (err) {
      toast.error(friendly(err, 'Não foi possível criar o link.'))
    } finally {
      setBusy(false)
    }
  }

  const copy = async () => {
    if (!info?.url) return
    try {
      await navigator.clipboard.writeText(info.url)
      toast.success('Link copiado. Cole na plataforma.')
    } catch {
      toast.error('Não foi possível copiar. Selecione o link e copie com Ctrl+C.')
    }
  }

  if (!info) {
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

  if (!info.tableReady) {
    return <div className={cn(cardClass, 'p-5 text-sm text-slate-600')}>A venda por link ainda não foi ativada no banco de dados desta instalação.</div>
  }

  return (
    <div className={cn(cardClass, 'p-5 space-y-5')}>
      <div>
        <h2 className="font-semibold text-slate-900">Ligar à plataforma de pagamento</h2>
        <p className="text-sm text-slate-500 mt-0.5">
          Para quem vende por link (produto digital, curso, dropshipping, serviço). Quando a plataforma avisa que pagou, a venda aparece aqui como <b>Pago</b>,
          você recebe o aviso de venda, ela entra no Lucro por anúncio e no resumo, e a cliente vai para &quot;Fechado&quot; no CRM (o follow-up para de chamar).
          Funciona com Kiwify, Hotmart, Cakto, Eduzz e Ticto. Outras plataformas: o CRM tenta ler e mostra aqui embaixo o que entendeu.
        </p>
      </div>

      {!info.url ? (
        <button onClick={() => create(false)} disabled={busy} className={buttonClass.primary}>
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />}
          Gerar meu link de avisos
        </button>
      ) : (
        <>
          <div>
            <p className="text-sm font-medium text-slate-700">1. Seu link (é como uma senha, não mostre para ninguém)</p>
            <div className="mt-2 flex gap-2 max-w-3xl">
              <input readOnly value={info.url} onFocus={e => e.target.select()}
                className="w-full h-9 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-mono text-slate-600" />
              <button onClick={copy} className={buttonClass.secondary}><Copy className="w-4 h-4" /> Copiar</button>
            </div>
            <p className="text-xs text-slate-500 mt-1">O mesmo link serve para todas as plataformas: o CRM reconhece quem mandou.</p>
          </div>

          <div className="text-sm text-slate-600">
            <p className="font-medium text-slate-700">2. Cole o link na sua plataforma</p>
            <ul className="mt-1 space-y-1">
              {WHERE.map(w => <li key={w.name}><b>{w.name}:</b> {w.steps}</li>)}
            </ul>
            <p className="text-xs text-slate-500 mt-1">
              Depois use o botão de teste da plataforma: o aviso aparece aqui embaixo. Um teste com venda paga vira um pedido de teste em Pedidos: é só mudar para &quot;Cancelado&quot;.
            </p>
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium text-slate-700">Últimos avisos recebidos</p>
              <div className="flex gap-2">
                <button onClick={refresh} className={buttonClass.secondary}><RefreshCw className="w-4 h-4" /> Atualizar</button>
                <button onClick={() => create(true)} disabled={busy} className={buttonClass.secondary}>Gerar link novo</button>
              </div>
            </div>
            {info.recent.length === 0 ? (
              <p className="text-sm text-slate-400 mt-2">Nenhum aviso ainda. Cole o link e faça o teste na plataforma.</p>
            ) : (
              <ul className="mt-2 divide-y divide-slate-100 border border-slate-100 rounded-lg">
                {info.recent.map((e, i) => (
                  <li key={i} className="px-3 py-2 text-sm flex gap-3">
                    <span className="text-slate-400 tabular-nums shrink-0">{when(e.received_at)}</span>
                    {kindIcon(e.kind)}
                    <span className="min-w-0">
                      <span className="font-medium text-slate-800">{PLATFORM_LABEL[e.platform] || e.platform} · {KIND_LABEL[e.kind] || e.kind}</span>
                      <span className="text-slate-500">
                        {[e.buyer_name, e.product, e.amount !== null ? formatBRL(e.amount) : null].filter(Boolean).map(x => ` · ${x}`).join('')}
                      </span>
                      <span className="block text-slate-500">{e.result}{e.platform === 'outra' && e.raw_event ? ` (situação lida: "${e.raw_event}")` : ''}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  )
}
