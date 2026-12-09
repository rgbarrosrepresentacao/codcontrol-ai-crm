'use client'
import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Copy, Loader2, RefreshCw, Link2, Check, X } from 'lucide-react'
import { cardClass, buttonClass } from '@/components/ui/page'
import { cn } from '@/lib/utils'

interface RecentEvent {
  received_at: string
  status_raw: string | null
  mapped_status: string | null
  phone_tail: string | null
  applied: boolean
  result: string | null
}
interface Info { url: string | null; autoUpdate: boolean; lastReceivedAt: string | null; events: RecentEvent[] }

const when = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

const NO_CONNECTION = 'Não consegui falar com o CRM agora. Confira a internet e tente de novo.'

/** Mensagem simples: falha de conexão do navegador vira um texto em português. */
function friendly(err: unknown, fallback: string): string {
  if (err instanceof TypeError) return NO_CONNECTION
  return err instanceof Error && err.message ? err.message : fallback
}

const wait = (ms: number) => new Promise(r => setTimeout(r, ms))

/** "Ligar à Logzz": a Logzz avisa o CRM quando o pedido muda de situação. */
export default function LogzzWebhookCard({ onChanged }: { onChanged: () => void }) {
  const [info, setInfo] = useState<Info | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [busy, setBusy] = useState(false)

  /** Busca o link e os avisos. Se a conexão falhar, tenta mais uma vez. Nunca lança erro. */
  const load = useCallback(async (): Promise<boolean> => {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch('/api/logzz/webhook-settings', { cache: 'no-store' })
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
    if (!(await load())) toast.error('Não consegui atualizar agora. Tente de novo.')
  }

  const create = async (rotate: boolean) => {
    if (rotate && !confirm('Gerar um link novo? O link antigo para de funcionar e você vai precisar colar o novo na Logzz.')) return
    setBusy(true)
    try {
      const res = await fetch('/api/logzz/webhook-settings', { method: 'POST' })
      const d = await res.json().catch(() => ({}))
      if (!res.ok || !d.url) throw new Error(d.error || 'Não foi possível criar o link.')
      // Mostra o link na hora, sem depender de outra busca.
      setInfo(prev => ({ url: d.url, autoUpdate: prev?.autoUpdate ?? false, lastReceivedAt: prev?.lastReceivedAt ?? null, events: prev?.events ?? [] }))
      setLoadFailed(false)
      toast.success(rotate ? 'Link novo criado. Cole na Logzz no lugar do antigo.' : 'Link criado. Agora cole na Logzz.')
    } catch (err) {
      toast.error(friendly(err, 'Não foi possível criar o link.'))
    } finally {
      setBusy(false)
    }
  }

  const toggleAuto = async (on: boolean) => {
    setBusy(true)
    try {
      const res = await fetch('/api/logzz/webhook-settings', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ autoUpdate: on }) })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(d.error || 'Não foi possível mudar.')
      setInfo(prev => (prev ? { ...prev, autoUpdate: on } : prev))
      toast.success(on ? 'Pronto: a situação dos pedidos agora muda sozinha.' : 'Desligado: o CRM só escuta os avisos.')
      onChanged()
    } catch (err) {
      toast.error(friendly(err, 'Não foi possível mudar.'))
    } finally {
      setBusy(false)
    }
  }

  const copy = async () => {
    if (!info?.url) return
    try {
      await navigator.clipboard.writeText(info.url)
      toast.success('Link copiado. Cole na Logzz.')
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

  return (
    <div className={cn(cardClass, 'p-5 space-y-5')}>
      <div>
        <h2 className="font-semibold text-slate-900">Ligar à Logzz</h2>
        <p className="text-sm text-slate-500 mt-0.5">
          A Logzz avisa o CRM quando o pedido é agendado, sai para entrega, é entregue ou frustra. Assim a situação aqui e o Lucro por anúncio se atualizam sem você mexer.
        </p>
      </div>

      {!info.url ? (
        <button onClick={() => create(false)} disabled={busy} className={buttonClass.primary}>
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />}
          Gerar meu link da Logzz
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
          </div>

          <div className="text-sm text-slate-600">
            <p className="font-medium text-slate-700">2. Na Logzz</p>
            <ol className="mt-1 list-decimal list-inside space-y-0.5">
              <li>Abra <b>Integrações → Webhook → Nova Integração</b>.</li>
              <li>Em produtos, escolha <b>Todos os produtos</b>. Em status, <b>Todos os status</b>.</li>
              <li>Cole o link acima e salve.</li>
              <li>Clique em <b>Testar → Enviar</b>. O aviso de teste aparece aqui embaixo.</li>
            </ol>
          </div>

          <div>
            <p className="text-sm font-medium text-slate-700">3. Atualizar sozinho</p>
            <label className="mt-2 flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={info.autoUpdate} disabled={busy} onChange={e => toggleAuto(e.target.checked)} />
              Mudar a situação dos pedidos quando a Logzz avisar
            </label>
            {!info.autoUpdate && (
              <p className="text-xs text-slate-400 mt-1">Desligado: o CRM só escuta e mostra o que faria. Ligue depois de conferir os primeiros avisos.</p>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium text-slate-700">Últimos avisos da Logzz</p>
              <div className="flex gap-2">
                <button onClick={refresh} className={buttonClass.secondary}><RefreshCw className="w-4 h-4" /> Atualizar</button>
                <button onClick={() => create(true)} disabled={busy} className={buttonClass.secondary}>Gerar link novo</button>
              </div>
            </div>
            {info.events.length === 0 ? (
              <p className="text-sm text-slate-400 mt-2">Nenhum aviso ainda. Faça o teste na Logzz (passo 2).</p>
            ) : (
              <ul className="mt-2 divide-y divide-slate-100 border border-slate-100 rounded-lg">
                {info.events.map((e, i) => (
                  <li key={i} className="px-3 py-2 text-sm flex gap-3">
                    <span className="text-slate-400 tabular-nums shrink-0">{when(e.received_at)}</span>
                    {e.applied ? <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" /> : <X className="w-4 h-4 text-slate-300 shrink-0 mt-0.5" />}
                    <span className="min-w-0">
                      <span className="font-medium text-slate-800">{e.status_raw || 'sem situação'}</span>
                      {e.phone_tail && <span className="text-slate-400"> · {e.phone_tail}</span>}
                      <span className="block text-slate-500">{e.result}</span>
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
