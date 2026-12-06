'use client'

import { useState, useEffect } from 'react'
import { supabase } from '@/lib/supabase'
import { ShoppingBag, Loader2, AlertCircle, Copy, MessageCircle, RefreshCw, BellOff } from 'lucide-react'
import { toast } from 'sonner'
import { formatBRL } from '@/services/whatsapp/product-sheet'

type OrderStatus = 'lancar' | 'lancado' | 'entregue' | 'frustrado' | 'cancelado'

interface Order {
  id: string
  contact_id: string | null
  product_name: string | null
  variation: string | null
  quantity: number
  total_price: number | null
  used_promo: boolean
  customer_name: string | null
  customer_phone: string | null
  cpf: string | null
  cep: string | null
  street: string | null
  number: string | null
  complement: string | null
  neighborhood: string | null
  city: string | null
  state: string | null
  reference: string | null
  delivery_preference: string | null
  notes: string | null
  status: OrderStatus
  notification_status: 'pendente' | 'enviado' | 'falhou' | 'desligado'
  created_at: string
}

const STATUS: { value: OrderStatus; label: string; cls: string }[] = [
  { value: 'lancar', label: 'Lançar na Logzz', cls: 'bg-amber-100 text-amber-800 border-amber-200' },
  { value: 'lancado', label: 'Lançado', cls: 'bg-blue-100 text-blue-800 border-blue-200' },
  { value: 'entregue', label: 'Entregue', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  { value: 'frustrado', label: 'Frustrado', cls: 'bg-rose-100 text-rose-800 border-rose-200' },
  { value: 'cancelado', label: 'Cancelado', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
]
const statusInfo = (s: OrderStatus) => STATUS.find(x => x.value === s) || STATUS[0]

function address(o: Order): string {
  const l1 = [o.street, o.number].filter(Boolean).join(', ') + (o.complement ? ` (${o.complement})` : '')
  const city = [o.city, o.state].filter(Boolean).join('/')
  return [l1, o.neighborhood, city, o.cep ? `CEP ${o.cep}` : null].filter(Boolean).join(' — ')
}

function copyText(o: Order): string {
  return [
    `Produto: ${o.product_name || ''}${o.variation ? ` — ${o.variation}` : ''}`,
    `Quantidade: ${o.quantity}`,
    `Valor: ${formatBRL(o.total_price) || 'conferir'}`,
    `Nome: ${o.customer_name || ''}`,
    `Telefone: ${o.customer_phone || ''}`,
    o.cpf ? `CPF: ${o.cpf}` : null,
    `CEP: ${o.cep || ''}`,
    `Rua: ${o.street || ''}`,
    `Número: ${o.number || ''}`,
    o.complement ? `Complemento: ${o.complement}` : null,
    `Bairro: ${o.neighborhood || ''}`,
    `Cidade: ${o.city || ''}/${o.state || ''}`,
    o.reference ? `Referência: ${o.reference}` : null,
    o.delivery_preference ? `Preferência de entrega: ${o.delivery_preference}` : null,
    o.notes ? `Obs.: ${o.notes}` : null,
  ].filter(Boolean).join('\n')
}

export default function OrdersPage() {
  const [orders, setOrders] = useState<Order[]>([])
  const [loading, setLoading] = useState(true)
  const [tableMissing, setTableMissing] = useState(false)
  const [filter, setFilter] = useState<OrderStatus | 'todos'>('lancar')

  function load() {
    return supabase
      .from('orders')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(300)
      .then(({ data, error }) => {
        if (error) {
          if (error.code === '42P01' || /relation .* does not exist/i.test(error.message)) setTableMissing(true)
          else toast.error('Erro ao carregar pedidos: ' + error.message)
        } else {
          setOrders((data || []) as Order[])
        }
        setLoading(false)
      })
  }

  useEffect(() => { load() }, [])

  async function changeStatus(o: Order, status: OrderStatus) {
    const prev = o.status
    setOrders(list => list.map(x => x.id === o.id ? { ...x, status } : x))
    const { error } = await supabase.from('orders').update({ status }).eq('id', o.id)
    if (error) {
      setOrders(list => list.map(x => x.id === o.id ? { ...x, status: prev } : x))
      toast.error('Não foi possível mudar o status: ' + error.message)
    } else {
      toast.success(`Pedido marcado como "${statusInfo(status).label}"`)
    }
  }

  async function copy(o: Order) {
    try {
      await navigator.clipboard.writeText(copyText(o))
      toast.success('Dados copiados. Cole na Logzz.')
    } catch {
      toast.error('Não foi possível copiar.')
    }
  }

  const counts = STATUS.reduce<Record<string, number>>((acc, s) => {
    acc[s.value] = orders.filter(o => o.status === s.value).length
    return acc
  }, {})
  const visible = filter === 'todos' ? orders : orders.filter(o => o.status === filter)
  const confirmedValue = orders.filter(o => o.status !== 'cancelado').reduce((sum, o) => sum + (Number(o.total_price) || 0), 0)
  const deliveredValue = orders.filter(o => o.status === 'entregue').reduce((sum, o) => sum + (Number(o.total_price) || 0), 0)

  return (
    <div className="p-8">
      <header className="flex justify-between items-center mb-6">
        <div>
          <h1 className="text-3xl font-black text-slate-900 tracking-tight">Pedidos</h1>
          <p className="text-slate-500 text-sm mt-1">Vendas confirmadas pela cliente no WhatsApp. Lance na Logzz e atualize o status aqui.</p>
        </div>
        <button onClick={() => { setLoading(true); load() }} className="border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold px-4 py-2.5 rounded-xl flex items-center gap-2 text-sm">
          <RefreshCw size={16} /> Atualizar
        </button>
      </header>

      {tableMissing && !loading && (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 p-4 rounded-2xl mb-8 text-sm flex gap-3">
          <AlertCircle size={18} className="shrink-0 mt-0.5" />
          <span>A tabela de pedidos ainda não existe neste banco. Aplique a migração <code className="font-mono">20261206_orders.sql</code> no Supabase.</span>
        </div>
      )}

      {!tableMissing && (
        <>
          <div className="grid grid-cols-3 gap-4 mb-6">
            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <p className="text-xs font-bold text-slate-500 uppercase">A lançar na Logzz</p>
              <p className="text-2xl font-black text-amber-600">{counts.lancar || 0}</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <p className="text-xs font-bold text-slate-500 uppercase">Vendido (sem cancelados)</p>
              <p className="text-2xl font-black text-slate-900">{formatBRL(confirmedValue)}</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <p className="text-xs font-bold text-slate-500 uppercase">Entregue (recebido)</p>
              <p className="text-2xl font-black text-emerald-600">{formatBRL(deliveredValue)}</p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 mb-6">
            {STATUS.map(s => (
              <button key={s.value} onClick={() => setFilter(s.value)}
                className={`px-3 py-1.5 rounded-full text-xs font-bold border ${filter === s.value ? s.cls : 'bg-white text-slate-500 border-slate-200'}`}>
                {s.label} ({counts[s.value] || 0})
              </button>
            ))}
            <button onClick={() => setFilter('todos')}
              className={`px-3 py-1.5 rounded-full text-xs font-bold border ${filter === 'todos' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-500 border-slate-200'}`}>
              Todos ({orders.length})
            </button>
          </div>
        </>
      )}

      {loading ? (
        <div className="flex justify-center py-20"><Loader2 className="animate-spin text-emerald-600" size={32} /></div>
      ) : !tableMissing && visible.length === 0 ? (
        <div className="text-center py-20 text-slate-400">
          <ShoppingBag size={40} className="mx-auto mb-3" />
          <p className="font-bold">Nenhum pedido aqui.</p>
          <p className="text-sm">Quando uma cliente confirmar o resumo do pedido no WhatsApp, ele aparece nesta tela.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {visible.map(o => {
            const st = statusInfo(o.status)
            return (
              <div key={o.id} className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm text-slate-900">
                <div className="flex flex-wrap justify-between items-start gap-3 mb-3">
                  <div>
                    <p className="font-black text-lg">
                      {o.product_name || 'Produto não identificado'}{o.variation ? ` — ${o.variation}` : ''}
                      <span className="text-slate-400 font-bold text-sm"> × {o.quantity}</span>
                    </p>
                    <p className="text-sm">
                      <span className="font-black text-emerald-700">{formatBRL(o.total_price) || 'Valor: conferir na conversa'}</span>
                      {o.total_price !== null && (
                        <span className={`ml-2 text-xs font-bold px-2 py-0.5 rounded-full ${o.used_promo ? 'bg-fuchsia-100 text-fuchsia-700' : 'bg-slate-100 text-slate-600'}`}>
                          {o.used_promo ? 'com promoção' : 'preço normal'}
                        </span>
                      )}
                      <span className="ml-2 text-xs text-slate-400">{new Date(o.created_at).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}</span>
                    </p>
                  </div>
                  <select value={o.status} onChange={e => changeStatus(o, e.target.value as OrderStatus)}
                    className={`text-sm font-bold border rounded-xl px-3 py-2 ${st.cls}`}>
                    {STATUS.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
                  </select>
                </div>

                <div className="grid md:grid-cols-2 gap-x-6 gap-y-1 text-sm text-slate-700">
                  <p><span className="font-bold">Cliente:</span> {o.customer_name || '—'}</p>
                  <p><span className="font-bold">WhatsApp:</span> {o.customer_phone || '—'}</p>
                  <p className="md:col-span-2"><span className="font-bold">Endereço:</span> {address(o) || '—'}</p>
                  {o.reference && <p className="md:col-span-2"><span className="font-bold">Referência:</span> {o.reference}</p>}
                  {o.cpf && <p><span className="font-bold">CPF:</span> {o.cpf}</p>}
                  {o.delivery_preference && <p><span className="font-bold">Preferência de entrega:</span> {o.delivery_preference}</p>}
                  {o.notes && <p className="md:col-span-2"><span className="font-bold">Obs.:</span> {o.notes}</p>}
                </div>

                {o.notification_status === 'falhou' && (
                  <p className="mt-3 text-xs font-bold text-rose-600 flex items-center gap-1">
                    <BellOff size={14} /> O aviso desta venda não chegou no seu WhatsApp. Confira o número de alerta em Configurações.
                  </p>
                )}

                <div className="flex flex-wrap gap-2 mt-4">
                  <button onClick={() => copy(o)} className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-3 py-2 rounded-xl flex items-center gap-2 text-xs">
                    <Copy size={14} /> Copiar dados para a Logzz
                  </button>
                  {o.contact_id && (
                    <a href={`/dashboard/chat?contactId=${encodeURIComponent(o.contact_id)}`}
                      className="border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold px-3 py-2 rounded-xl flex items-center gap-2 text-xs">
                      <MessageCircle size={14} /> Abrir conversa
                    </a>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
