'use client'

import { useState, useEffect } from 'react'
import { supabase } from '@/lib/supabase'
import { ShoppingBag, Loader2, AlertCircle, Copy, MessageCircle, RefreshCw, BellOff, Link2, Truck, CreditCard, BellRing, Star } from 'lucide-react'
import { toast } from 'sonner'
import { formatBRL } from '@/services/whatsapp/product-sheet'
import { PageShell, PageHeader, StatCard, EmptyState, cardClass, buttonClass } from '@/components/ui/page'
import LogzzWebhookCard from './LogzzWebhookCard'
import DeliveryNoticesCard from './DeliveryNoticesCard'
import PaymentWebhookCard from './PaymentWebhookCard'
import PixReminderCard from './PixReminderCard'
import ReviewRequestCard from './ReviewRequestCard'
import { formatDateBr, weekdayPt } from '@/services/delivery/notice-text'

type OrderStatus = 'lancar' | 'lancado' | 'entregue' | 'frustrado' | 'aguardando_pagamento' | 'pago' | 'cancelado'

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
  delivery_date?: string | null
  logzz_status?: string | null
  sale_type?: string | null
  payment_platform?: string | null
  payment_fee?: number | null
}

const STATUS: { value: OrderStatus; label: string; cls: string }[] = [
  { value: 'lancar', label: 'Lançar na Logzz', cls: 'bg-amber-100 text-amber-800 border-amber-200' },
  { value: 'lancado', label: 'Lançado', cls: 'bg-blue-100 text-blue-800 border-blue-200' },
  { value: 'entregue', label: 'Entregue', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  { value: 'frustrado', label: 'Frustrado', cls: 'bg-rose-100 text-rose-800 border-rose-200' },
  { value: 'aguardando_pagamento', label: 'Aguardando pagamento', cls: 'bg-orange-50 text-orange-700 border-orange-200' },
  { value: 'pago', label: 'Pago (link)', cls: 'bg-teal-100 text-teal-800 border-teal-200' },
  { value: 'cancelado', label: 'Cancelado', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
]
const PLATFORM_NAME: Record<string, string> = { kiwify: 'Kiwify', hotmart: 'Hotmart', cakto: 'Cakto', eduzz: 'Eduzz', ticto: 'Ticto', outra: 'Outra plataforma' }
const statusInfo = (s: OrderStatus) => STATUS.find(x => x.value === s) || STATUS[0]
// Pedido "Do meu jeito" não vai para a Logzz: a loja separa e envia.
const OWN_WAY_LABEL: Partial<Record<OrderStatus, string>> = { lancar: 'Para enviar', lancado: 'Enviado' }
const labelFor = (s: OrderStatus, ownWay: boolean) => (ownWay && OWN_WAY_LABEL[s]) || statusInfo(s).label

function address(o: Order): string {
  const l1 = [o.street, o.number].filter(Boolean).join(', ') + (o.complement ? ` (${o.complement})` : '')
  const city = [o.city, o.state].filter(Boolean).join('/')
  return [l1, o.neighborhood, city, o.cep ? `CEP ${o.cep}` : null].filter(Boolean).join(' — ')
}

function copyText(o: Order): string {
  if (o.sale_type === 'livre') {
    return [
      `Produto: ${o.product_name || ''}${o.variation ? ` — ${o.variation}` : ''}`,
      `Quantidade: ${o.quantity}`,
      `Valor: ${formatBRL(o.total_price) || 'conferir'}`,
      `Nome: ${o.customer_name || ''}`,
      `Telefone: ${o.customer_phone || ''}`,
      o.cpf ? `CPF: ${o.cpf}` : null,
      address(o) ? `Endereço: ${address(o)}` : null,
      o.reference ? `Referência: ${o.reference}` : null,
      o.delivery_preference ? `Preferência de entrega: ${o.delivery_preference}` : null,
      o.notes ? `Obs.: ${o.notes}` : null,
    ].filter(Boolean).join('\n')
  }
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
  const [showLogzz, setShowLogzz] = useState(false)
  const [showNotices, setShowNotices] = useState(false)
  const [showPayments, setShowPayments] = useState(false)
  const [showReminder, setShowReminder] = useState(false)
  const [showReviews, setShowReviews] = useState(false)
  const [accountType, setAccountType] = useState<string | null>(null)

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

  useEffect(() => {
    supabase.from('profiles').select('business_type').maybeSingle()
      .then(({ data }) => setAccountType(data?.business_type ?? null))
  }, [])

  async function changeStatus(o: Order, status: OrderStatus) {
    const prev = o.status
    setOrders(list => list.map(x => x.id === o.id ? { ...x, status } : x))
    const { error } = await supabase.from('orders').update({ status }).eq('id', o.id)
    if (error) {
      setOrders(list => list.map(x => x.id === o.id ? { ...x, status: prev } : x))
      toast.error('Não foi possível mudar o status: ' + error.message)
    } else {
      toast.success(`Pedido marcado como "${labelFor(status, o.sale_type === 'livre')}"`)
      // Entregue: o servidor avisa a Meta (se você escolheu avisar na entrega, em Lucro).
      if (status === 'entregue' && prev !== 'entregue') {
        fetch('/api/ads/delivered', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orderId: o.id }) }).catch(() => {})
      }
    }
  }

  async function copy(o: Order) {
    try {
      await navigator.clipboard.writeText(copyText(o))
      toast.success(o.sale_type === 'livre' ? 'Dados do pedido copiados.' : 'Dados copiados. Cole na Logzz.')
    } catch {
      toast.error('Não foi possível copiar.')
    }
  }

  const counts = STATUS.reduce<Record<string, number>>((acc, s) => {
    acc[s.value] = orders.filter(o => o.status === s.value).length
    return acc
  }, {})
  const visible = filter === 'todos' ? orders : orders.filter(o => o.status === filter)
  // Os nomes dos filtros seguem o jeito de vender da conta.
  const ownView = accountType === 'livre'
    || (orders.some(o => o.sale_type === 'livre') && !orders.some(o => !o.sale_type || o.sale_type === 'entrega'))
  const confirmedValue = orders.filter(o => o.status !== 'cancelado' && o.status !== 'aguardando_pagamento').reduce((sum, o) => sum + (Number(o.total_price) || 0), 0)
  const deliveredValue = orders.filter(o => o.status === 'entregue' || o.status === 'pago').reduce((sum, o) => sum + (Number(o.total_price) || 0), 0)

  return (
    <PageShell>
      <PageHeader
        title="Pedidos"
        description="Vendas confirmadas no WhatsApp e vendas pagas pelo link (Kiwify, Hotmart, Cakto, Eduzz, Ticto)."
        actions={<div className="flex flex-wrap items-center gap-2 sm:justify-end sm:max-w-[620px]">
          <button onClick={() => setShowLogzz(v => !v)} className={buttonClass.secondary}>
            <Link2 size={15} /> Ligar à Logzz
          </button>
          <button onClick={() => setShowPayments(v => !v)} className={buttonClass.secondary}>
            <CreditCard size={15} /> Ligar à plataforma de pagamento
          </button>
          <button onClick={() => setShowNotices(v => !v)} className={buttonClass.secondary}>
            <Truck size={15} /> Avisos de entrega
          </button>
          <button onClick={() => setShowReminder(v => !v)} className={buttonClass.secondary}>
            <BellRing size={15} /> Lembrete de Pix
          </button>
          <button onClick={() => setShowReviews(v => !v)} className={buttonClass.secondary}>
            <Star size={15} /> Avaliação no Google
          </button>
          <button onClick={() => { setLoading(true); load() }} className={buttonClass.secondary}>
            <RefreshCw size={15} /> Atualizar
          </button>
        </div>}
      />

      {showLogzz && <LogzzWebhookCard onChanged={() => load()} />}
      {showNotices && <DeliveryNoticesCard />}
      {showPayments && <PaymentWebhookCard onChanged={() => load()} />}
      {showReminder && <PixReminderCard />}
      {showReviews && <ReviewRequestCard />}

      {tableMissing && !loading && (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 p-4 rounded-xl text-sm flex gap-3">
          <AlertCircle size={18} className="shrink-0 mt-0.5" />
          <span>A tabela de pedidos ainda não existe neste banco. Aplique a migração <code className="font-mono">20261206_orders.sql</code> no Supabase.</span>
        </div>
      )}

      {!tableMissing && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <StatCard label={ownView ? 'Para enviar' : 'A lançar na Logzz'} value={counts.lancar || 0} tone={counts.lancar ? 'amber' : 'slate'} />
            <StatCard label="Vendido (sem cancelados)" value={formatBRL(confirmedValue) || 'R$ 0,00'} />
            <StatCard label="Recebido (entregue ou pago)" value={formatBRL(deliveredValue) || 'R$ 0,00'} tone="emerald" />
          </div>

          <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
            {STATUS.map(s => (
              <button key={s.value} onClick={() => setFilter(s.value)}
                className={`shrink-0 h-8 px-3 rounded-full text-[13px] font-medium border transition-colors ${filter === s.value ? s.cls : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}>
                {labelFor(s.value, ownView)} <span className="opacity-60">{counts[s.value] || 0}</span>
              </button>
            ))}
            <button onClick={() => setFilter('todos')}
              className={`shrink-0 h-8 px-3 rounded-full text-[13px] font-medium border transition-colors ${filter === 'todos' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}>
              Todos <span className="opacity-60">{orders.length}</span>
            </button>
          </div>
        </>
      )}

      {loading ? (
        <div className="flex justify-center py-20"><Loader2 className="animate-spin text-emerald-600" size={28} /></div>
      ) : !tableMissing && visible.length === 0 ? (
        <EmptyState icon={<ShoppingBag size={22} />} title="Nenhum pedido aqui">
          Quando uma cliente confirmar o resumo do pedido no WhatsApp, ele aparece nesta tela.
        </EmptyState>
      ) : (
        <div className="space-y-3">
          {visible.map(o => {
            const st = statusInfo(o.status)
            return (
              <div key={o.id} className={`${cardClass} p-4 sm:p-5 text-slate-900`}>
                <div className="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-3 mb-4">
                  <div className="min-w-0">
                    <p className="font-semibold text-base">
                      {o.product_name || 'Produto não identificado'}{o.variation ? ` — ${o.variation}` : ''}
                      <span className="text-slate-400 font-normal text-sm"> × {o.quantity}</span>
                    </p>
                    <div className="flex flex-wrap items-center gap-2 mt-1 text-sm">
                      <span className="font-semibold text-emerald-700">{formatBRL(o.total_price) || 'Valor: conferir na conversa'}</span>
                      {o.total_price !== null && (
                        <span className={`text-xs font-medium px-2 py-0.5 rounded-md ${o.used_promo ? 'bg-fuchsia-50 text-fuchsia-700' : 'bg-slate-100 text-slate-600'}`}>
                          {o.used_promo ? 'com promoção' : 'preço normal'}
                        </span>
                      )}
                      <span className="text-xs text-slate-400">{new Date(o.created_at).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}</span>
                    </div>
                  </div>
                  <select value={o.status} onChange={e => changeStatus(o, e.target.value as OrderStatus)}
                    className={`h-9 text-sm font-medium border rounded-lg px-3 w-full sm:w-auto ${st.cls}`}>
                    {STATUS.map(s => <option key={s.value} value={s.value}>{labelFor(s.value, o.sale_type === 'livre')}</option>)}
                  </select>
                </div>

                <dl className="grid md:grid-cols-2 gap-x-6 gap-y-2 text-sm">
                  <Field label="Cliente">{o.customer_name || '—'}</Field>
                  <Field label="WhatsApp">{o.customer_phone || '—'}</Field>
                  {o.sale_type === 'link'
                    ? <Field label="Venda por link">{[o.payment_platform ? PLATFORM_NAME[o.payment_platform] || o.payment_platform : null, o.payment_fee ? `taxa ${formatBRL(o.payment_fee)}` : null].filter(Boolean).join(' · ') || '—'}</Field>
                    : (o.sale_type !== 'livre' || address(o)) && <Field label="Endereço" wide>{address(o) || '—'}</Field>}
                  {o.reference && <Field label="Referência" wide>{o.reference}</Field>}
                  {o.cpf && <Field label="CPF">{o.cpf}</Field>}
                  {o.delivery_preference && <Field label="Preferência de entrega">{o.delivery_preference}</Field>}
                  {(o.delivery_date || o.logzz_status) && (
                    <Field label="Entrega (Logzz)">
                      {[o.delivery_date ? `${weekdayPt(o.delivery_date)}, ${formatDateBr(o.delivery_date)}` : null, o.logzz_status].filter(Boolean).join(' · ')}
                    </Field>
                  )}
                  {o.notes && <Field label="Observações" wide>{o.notes}</Field>}
                </dl>

                {o.notification_status === 'falhou' && (
                  <p className="mt-3 text-xs font-medium text-rose-600 flex items-center gap-1.5">
                    <BellOff size={14} /> O aviso desta venda não chegou no seu WhatsApp. Confira o número de alerta em Configurações.
                  </p>
                )}

                <div className="flex flex-wrap gap-2 mt-4 pt-4 border-t border-slate-100">
                  {o.sale_type !== 'link' && (
                    <button onClick={() => copy(o)} className={buttonClass.primary}>
                      <Copy size={15} /> {o.sale_type === 'livre' ? 'Copiar dados do pedido' : 'Copiar dados para a Logzz'}
                    </button>
                  )}
                  {o.contact_id && (
                    <a href={`/dashboard/chat?contactId=${encodeURIComponent(o.contact_id)}`} className={buttonClass.secondary}>
                      <MessageCircle size={15} /> Abrir conversa
                    </a>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </PageShell>
  )
}

function Field({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? 'md:col-span-2' : undefined}>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="text-slate-800">{children}</dd>
    </div>
  )
}
