'use client'

import { useState, useEffect } from 'react'
import { supabase } from '@/lib/supabase'
import { Plus, Trash2, Edit3, Package, Loader2, AlertCircle, Eye, X } from 'lucide-react'
import { toast } from 'sonner'
import {
  formatProductSheet, formatBRL, parseBRL, isSheetActive,
  PRODUCT_STATUS_LABELS, PROMO_RULE_LABELS, isPromoActive,
  type Product, type ProductStatus, type PromoRule, type QA,
} from '@/services/whatsapp/product-sheet'
import { parseCoverageList, hasCoverageRestriction } from '@/services/logistics/coverage'

interface Campaign { id: string; name: string }

interface FormState {
  name: string
  sku: string
  status: ProductStatus
  campaign_id: string
  description: string
  benefits: string
  regular_price: string
  promo_price: string
  promo_rule: PromoRule
  promo_starts_at: string
  promo_ends_at: string
  offers: { label: string; price: string }[]
  sizes: string
  colors: string
  size_guide: string
  cost: string
  logzz_product_code: string
  payment_terms: string
  delivery_regions: string
  delivery_time: string
  delivery_cities: string
  warranty: string
  policies: string
  availability: string
  faqs: QA[]
  objections: QA[]
  approved_arguments: string
  approved_proofs: string
  use_in_ai: boolean
}

const EMPTY: FormState = {
  name: '', sku: '', status: 'teste', campaign_id: '',
  description: '', benefits: '',
  regular_price: '', promo_price: '', promo_rule: 'negociacao', promo_starts_at: '', promo_ends_at: '', offers: [],
  sizes: '', colors: '', size_guide: '',
  cost: '', logzz_product_code: '',
  payment_terms: 'Pagamento na entrega.', delivery_regions: '', delivery_time: '', delivery_cities: '',
  warranty: '', policies: '', availability: '',
  faqs: [], objections: [],
  approved_arguments: '', approved_proofs: '',
  use_in_ai: true,
}

const money = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v).replace('.', ','))

function toForm(p: Product): FormState {
  return {
    name: p.name || '', sku: p.sku || '', status: p.status, campaign_id: p.campaign_id || '',
    description: p.description || '', benefits: p.benefits || '',
    regular_price: money(p.regular_price), promo_price: money(p.promo_price),
    promo_rule: p.promo_rule || 'negociacao',
    promo_starts_at: p.promo_starts_at?.slice(0, 10) || '', promo_ends_at: p.promo_ends_at?.slice(0, 10) || '',
    offers: (p.offers || []).map(o => ({ label: o.label || '', price: money(o.price) })),
    sizes: p.sizes || '', colors: p.colors || '', size_guide: p.size_guide || '',
    cost: money(p.cost), logzz_product_code: p.logzz_product_code || '',
    payment_terms: p.payment_terms || '', delivery_regions: p.delivery_regions || '',
    delivery_time: p.delivery_time || '', warranty: p.warranty || '',
    delivery_cities: p.delivery_cities || '',
    policies: p.policies || '', availability: p.availability || '',
    faqs: p.faqs || [], objections: p.objections || [],
    approved_arguments: p.approved_arguments || '', approved_proofs: p.approved_proofs || '',
    use_in_ai: p.use_in_ai,
  }
}

function toRow(f: FormState) {
  const txt = (s: string) => s.trim() || null
  return {
    name: f.name.trim(), sku: txt(f.sku), status: f.status, campaign_id: f.campaign_id || null,
    description: txt(f.description), benefits: txt(f.benefits),
    regular_price: parseBRL(f.regular_price), promo_price: parseBRL(f.promo_price),
    promo_rule: f.promo_rule, promo_starts_at: f.promo_starts_at || null, promo_ends_at: f.promo_ends_at || null,
    offers: f.offers.filter(o => o.label.trim()).map(o => ({ label: o.label.trim(), price: parseBRL(o.price) })),
    sizes: txt(f.sizes), colors: txt(f.colors), size_guide: txt(f.size_guide),
    cost: parseBRL(f.cost), logzz_product_code: txt(f.logzz_product_code),
    payment_terms: txt(f.payment_terms), delivery_regions: txt(f.delivery_regions),
    delivery_time: txt(f.delivery_time), warranty: txt(f.warranty),
    delivery_cities: txt(f.delivery_cities),
    policies: txt(f.policies), availability: txt(f.availability),
    faqs: f.faqs.filter(x => x.q.trim() && x.a.trim()),
    objections: f.objections.filter(x => x.q.trim() && x.a.trim()),
    approved_arguments: txt(f.approved_arguments), approved_proofs: txt(f.approved_proofs),
    use_in_ai: f.use_in_ai,
  }
}

const inputCls = 'w-full bg-slate-50 border border-slate-200 text-slate-900 placeholder:text-slate-400 rounded-xl p-2.5 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 outline-none text-sm'
const labelCls = 'block text-xs font-bold text-slate-600 mb-1'

function Field({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return <div className={wide ? 'col-span-2' : ''}><label className={labelCls}>{label}</label>{children}</div>
}

function PairList({ title, items, onChange, qLabel, aLabel }: {
  title: string; items: QA[]; onChange: (v: QA[]) => void; qLabel: string; aLabel: string
}) {
  return (
    <div className="col-span-2">
      <div className="flex items-center justify-between mb-1">
        <label className={labelCls}>{title}</label>
        <button type="button" onClick={() => onChange([...items, { q: '', a: '' }])} className="text-xs font-bold text-emerald-600 hover:text-emerald-700 flex items-center gap-1">
          <Plus size={14} /> Adicionar
        </button>
      </div>
      {items.length === 0 && <p className="text-xs text-slate-400">Nenhum item.</p>}
      <div className="space-y-2">
        {items.map((it, i) => (
          <div key={i} className="grid grid-cols-[1fr_2fr_auto] gap-2">
            <input className={inputCls} placeholder={qLabel} value={it.q}
              onChange={e => onChange(items.map((x, j) => j === i ? { ...x, q: e.target.value } : x))} />
            <input className={inputCls} placeholder={aLabel} value={it.a}
              onChange={e => onChange(items.map((x, j) => j === i ? { ...x, a: e.target.value } : x))} />
            <button type="button" onClick={() => onChange(items.filter((_, j) => j !== i))} className="p-2 text-slate-400 hover:text-rose-600"><X size={16} /></button>
          </div>
        ))}
      </div>
    </div>
  )
}

export default function ProductsPage() {
  const [products, setProducts] = useState<Product[]>([])
  const [campaigns, setCampaigns] = useState<Campaign[]>([])
  const [loading, setLoading] = useState(true)
  const [tableMissing, setTableMissing] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [isOpen, setIsOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState<FormState>(EMPTY)
  const [preview, setPreview] = useState<string | null>(null)

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setForm(f => ({ ...f, [k]: v }))

  useEffect(() => { fetchData() }, [])

  async function fetchData() {
    setLoading(true)
    try {
      const [prods, camps] = await Promise.all([
        supabase.from('products').select('*').order('created_at', { ascending: false }),
        supabase.from('campaigns').select('id, name').order('created_at', { ascending: false }),
      ])
      if (prods.error) {
        // Migração ainda não aplicada: tabela inexistente.
        setTableMissing(true)
        console.error(prods.error)
      } else {
        setTableMissing(false)
        setProducts((prods.data || []) as Product[])
      }
      setCampaigns(camps.data || [])
    } catch (error) {
      console.error(error)
      toast.error('Erro ao carregar produtos')
    } finally {
      setLoading(false)
    }
  }

  function openNew() {
    setEditingId(null)
    setForm(EMPTY)
    setIsOpen(true)
  }

  function openEdit(p: Product) {
    setEditingId(p.id)
    setForm(toForm(p))
    setIsOpen(true)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function handleSave() {
    if (!form.name.trim()) { toast.error('Informe o nome do produto'); return }
    const taken = products.find(p => form.campaign_id && p.campaign_id === form.campaign_id && p.id !== editingId)
    if (taken) { toast.error(`Essa campanha já tem a ficha "${taken.name}". Cada campanha aceita uma ficha.`); return }

    setSaving(true)
    try {
      const row = toRow(form)
      if (editingId) {
        const { data, error } = await supabase.from('products').update(row).eq('id', editingId).select().single()
        if (error) throw error
        setProducts(products.map(p => p.id === editingId ? data as Product : p))
        toast.success('Ficha atualizada!')
      } else {
        const { data: { user } } = await supabase.auth.getUser()
        const { data, error } = await supabase.from('products').insert({ ...row, user_id: user?.id }).select().single()
        if (error) throw error
        setProducts([data as Product, ...products])
        toast.success('Ficha criada!')
      }
      setIsOpen(false)
      setEditingId(null)
    } catch (error) {
      console.error(error)
      const msg = (error as { message?: string })?.message
      toast.error(`Erro ao salvar: ${msg || 'tente novamente'}`)
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete(p: Product) {
    if (!confirm(`Excluir a ficha "${p.name}"? A IA deixa de usar esses dados na campanha ligada.`)) return
    const { error } = await supabase.from('products').delete().eq('id', p.id)
    if (error) { toast.error(`Erro ao excluir: ${error.message}`); return }
    setProducts(products.filter(x => x.id !== p.id))
    toast.success('Ficha excluída')
  }

  function previewForm() {
    const fake = { id: editingId || 'novo', user_id: '', ...toRow(form) } as Product
    setPreview(formatProductSheet(fake))
  }

  return (
    <div className="p-8">
      <header className="flex justify-between items-center mb-8">
        <div>
          <h1 className="text-3xl font-black text-slate-900 tracking-tight">Produtos</h1>
          <p className="text-slate-500 text-sm mt-1">Ficha oficial de cada produto. A IA só afirma preço, prazo, garantia e ofertas que estiverem aqui.</p>
        </div>
        {!tableMissing && (
          <button onClick={openNew} className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-4 py-2.5 rounded-xl flex items-center gap-2 transition-all shadow-md text-sm">
            <Plus size={18} /> Novo Produto
          </button>
        )}
      </header>

      {tableMissing && !loading && (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 p-4 rounded-2xl mb-8 text-sm flex gap-3">
          <AlertCircle size={18} className="shrink-0 mt-0.5" />
          <span>A tabela de produtos ainda não existe neste banco. Aplique a migração <code className="font-mono">20261205_products_sheet.sql</code> no Supabase. Enquanto isso, a IA continua funcionando como antes.</span>
        </div>
      )}

      {isOpen && (
        <div className="bg-white border border-slate-200 p-6 rounded-2xl mb-8 shadow-sm text-slate-900">
          <h3 className="text-lg font-bold mb-4 text-emerald-600">{editingId ? 'Editar ficha do produto' : 'Nova ficha de produto'}</h3>

          <div className="grid grid-cols-2 gap-4">
            <Field label="Nome do produto *"><input className={inputCls} value={form.name} onChange={e => set('name', e.target.value)} placeholder="Ex: Escova Secadora X" /></Field>
            <Field label="SKU / código interno"><input className={inputCls} value={form.sku} onChange={e => set('sku', e.target.value)} /></Field>
            <Field label="Status">
              <select className={inputCls} value={form.status} onChange={e => set('status', e.target.value as ProductStatus)}>
                {Object.entries(PRODUCT_STATUS_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </Field>
            <Field label="Campanha ligada (Múltiplos Produtos)">
              <select className={inputCls} value={form.campaign_id} onChange={e => set('campaign_id', e.target.value)}>
                <option value="">Nenhuma (a IA não usa esta ficha)</option>
                {campaigns.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>

            <Field label="O que é o produto" wide><textarea className={`${inputCls} h-20`} value={form.description} onChange={e => set('description', e.target.value)} /></Field>
            <Field label="Benefícios" wide><textarea className={`${inputCls} h-20`} value={form.benefits} onChange={e => set('benefits', e.target.value)} /></Field>

            <Field label="Preço normal (R$)"><input className={inputCls} value={form.regular_price} onChange={e => set('regular_price', e.target.value)} placeholder="197,00" /></Field>
            <Field label="Preço promocional (R$)"><input className={inputCls} value={form.promo_price} onChange={e => set('promo_price', e.target.value)} placeholder="Opcional. Ex: 99,90" /></Field>

            {form.promo_price.trim() && (
              <>
                <Field label="Como a IA usa a promoção" wide>
                  <select className={inputCls} value={form.promo_rule} onChange={e => set('promo_rule', e.target.value as PromoRule)}>
                    {Object.entries(PROMO_RULE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </Field>
                <Field label="Promoção começa em (opcional)"><input type="date" className={inputCls} value={form.promo_starts_at} onChange={e => set('promo_starts_at', e.target.value)} /></Field>
                <Field label="Promoção termina em (opcional)"><input type="date" className={inputCls} value={form.promo_ends_at} onChange={e => set('promo_ends_at', e.target.value)} /></Field>
                <p className="col-span-2 text-xs text-slate-500 -mt-2">
                  Fora dessas datas a IA não fala da promoção. No modo padrão ela começa no preço normal e só libera o promocional se o cliente pedir desconto, achar caro ou estiver desistindo.
                </p>
              </>
            )}

            <div className="col-span-2">
              <div className="flex items-center justify-between mb-1">
                <label className={labelCls}>Ofertas / kits</label>
                <button type="button" onClick={() => set('offers', [...form.offers, { label: '', price: '' }])} className="text-xs font-bold text-emerald-600 hover:text-emerald-700 flex items-center gap-1"><Plus size={14} /> Adicionar</button>
              </div>
              {form.offers.length === 0 && <p className="text-xs text-slate-400">Nenhuma oferta.</p>}
              <div className="space-y-2">
                {form.offers.map((o, i) => (
                  <div key={i} className="grid grid-cols-[2fr_1fr_auto] gap-2">
                    <input className={inputCls} placeholder="Ex: Kit 3 unidades" value={o.label} onChange={e => set('offers', form.offers.map((x, j) => j === i ? { ...x, label: e.target.value } : x))} />
                    <input className={inputCls} placeholder="R$" value={o.price} onChange={e => set('offers', form.offers.map((x, j) => j === i ? { ...x, price: e.target.value } : x))} />
                    <button type="button" onClick={() => set('offers', form.offers.filter((_, j) => j !== i))} className="p-2 text-slate-400 hover:text-rose-600"><X size={16} /></button>
                  </div>
                ))}
              </div>
            </div>

            <div className="col-span-2 border-t border-slate-100 pt-4">
              <p className="text-sm font-bold text-slate-800">Tamanhos e cores <span className="font-normal text-slate-500">(roupas, calçados, etc. Deixe em branco se o produto não tiver)</span></p>
            </div>
            <Field label="Tamanhos disponíveis"><input className={inputCls} value={form.sizes} onChange={e => set('sizes', e.target.value)} placeholder="Ex: P, M, G, GG" /></Field>
            <Field label="Cores disponíveis"><input className={inputCls} value={form.colors} onChange={e => set('colors', e.target.value)} placeholder="Ex: Preto, Nude" /></Field>
            <Field label="Tabela de medidas / como escolher o tamanho" wide><textarea className={`${inputCls} h-20`} value={form.size_guide} onChange={e => set('size_guide', e.target.value)} placeholder="Ex: P veste 36-38 (até 60 kg); M veste 40-42 (61 a 70 kg); G veste 44-46 (71 a 80 kg)" /></Field>
            {(form.sizes.trim() || form.colors.trim()) && (
              <p className="col-span-2 text-xs text-slate-500 -mt-2">
                Separe as opções por vírgula. A IA só oferece o que estiver aqui e o pedido só é salvo com o tamanho/cor escolhidos. Se um tamanho esgotar, é só tirar da lista.
              </p>
            )}

            <Field label="Forma de pagamento" wide><input className={inputCls} value={form.payment_terms} onChange={e => set('payment_terms', e.target.value)} /></Field>
            <Field label="Regiões atendidas"><input className={inputCls} value={form.delivery_regions} onChange={e => set('delivery_regions', e.target.value)} placeholder="Ex: capitais do Sudeste" /></Field>
            <Field label="Prazo de entrega"><input className={inputCls} value={form.delivery_time} onChange={e => set('delivery_time', e.target.value)} placeholder="Ex: 1 a 3 dias úteis" /></Field>
            <Field label="Cidades onde a Logzz entrega este produto" wide>
              <textarea className={`${inputCls} h-28 font-mono`} value={form.delivery_cities} onChange={e => set('delivery_cities', e.target.value)}
                placeholder={'Uma cidade por linha. Ex:\nSão Paulo - SP\nGuarulhos - SP\nRJ   (sozinho = estado inteiro)\n\nDeixe vazio se entrega em todo o Brasil.'} />
              <p className="text-xs text-slate-500 mt-1">
                {(() => {
                  const cov = parseCoverageList(form.delivery_cities)
                  if (!hasCoverageRestriction(cov)) return 'Vazio = entrega em todo o Brasil. A IA ainda confere se o CEP existe nos Correios.'
                  return `${cov.cities.length} cidade(s)${cov.states.length ? ` e ${cov.states.length} estado(s) inteiro(s)` : ''}. Quando a cliente passar o CEP, a IA confere nos Correios e, se a cidade não estiver aqui, avisa com gentileza que ainda não entregamos lá e o lead vai para "Perdido" no Kanban.`
                })()}
              </p>
            </Field>
            <Field label="Garantia"><input className={inputCls} value={form.warranty} onChange={e => set('warranty', e.target.value)} /></Field>
            <Field label="Disponibilidade"><input className={inputCls} value={form.availability} onChange={e => set('availability', e.target.value)} /></Field>
            <Field label="Políticas (troca, devolução, frete)" wide><textarea className={`${inputCls} h-16`} value={form.policies} onChange={e => set('policies', e.target.value)} /></Field>

            <PairList title="Perguntas frequentes" items={form.faqs} onChange={v => set('faqs', v)} qLabel="Pergunta" aLabel="Resposta oficial" />
            <PairList title="Objeções e respostas aprovadas" items={form.objections} onChange={v => set('objections', v)} qLabel="Objeção (ex: tá caro)" aLabel="Como responder" />

            <Field label="Argumentos de venda aprovados" wide><textarea className={`${inputCls} h-16`} value={form.approved_arguments} onChange={e => set('approved_arguments', e.target.value)} /></Field>
            <Field label="Provas e depoimentos aprovados (reais)" wide><textarea className={`${inputCls} h-16`} value={form.approved_proofs} onChange={e => set('approved_proofs', e.target.value)} /></Field>

            <div className="col-span-2 border-t border-slate-200 pt-4 grid grid-cols-2 gap-4">
              <p className="col-span-2 text-xs font-bold uppercase text-slate-500">Interno (a IA nunca vê)</p>
              <Field label="Custo unitário (R$)"><input className={inputCls} value={form.cost} onChange={e => set('cost', e.target.value)} /></Field>
              <Field label="Código do produto na Logzz"><input className={inputCls} value={form.logzz_product_code} onChange={e => set('logzz_product_code', e.target.value)} /></Field>
            </div>

            <label className="col-span-2 flex items-center gap-2 text-sm font-semibold text-slate-700 cursor-pointer">
              <input type="checkbox" checked={form.use_in_ai} onChange={e => set('use_in_ai', e.target.checked)} className="accent-emerald-600 w-4 h-4" />
              Usar esta ficha no atendimento da IA
            </label>
          </div>

          <div className="flex justify-end gap-3 mt-6">
            <button onClick={() => { setIsOpen(false); setEditingId(null) }} className="text-slate-500 hover:text-slate-800 font-semibold text-sm">Cancelar</button>
            <button onClick={previewForm} className="bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 px-4 py-2.5 rounded-xl font-semibold text-sm flex items-center gap-2"><Eye size={16} /> Ver o que a IA recebe</button>
            <button onClick={handleSave} disabled={saving} className="bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white px-6 py-2.5 rounded-xl font-bold text-sm flex items-center gap-2">
              {saving && <Loader2 size={16} className="animate-spin" />} {editingId ? 'Salvar alterações' : 'Salvar ficha'}
            </button>
          </div>
        </div>
      )}

      {preview && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4" onClick={() => setPreview(null)}>
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[80vh] overflow-auto p-6" onClick={e => e.stopPropagation()}>
            <div className="flex justify-between items-center mb-3">
              <h3 className="font-bold text-slate-900">Texto que a IA recebe</h3>
              <button onClick={() => setPreview(null)} className="text-slate-400 hover:text-slate-700"><X size={18} /></button>
            </div>
            <pre className="whitespace-pre-wrap text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-xl p-4 font-mono">{preview}</pre>
          </div>
        </div>
      )}

      {loading ? (
        <div className="flex flex-col items-center justify-center h-64 text-slate-400">
          <Loader2 className="animate-spin mb-2 text-emerald-600" /> Carregando produtos...
        </div>
      ) : !tableMissing && products.length === 0 ? (
        <div className="text-center py-20 bg-white rounded-2xl border border-dashed border-slate-300 shadow-sm">
          <Package size={48} className="mx-auto mb-4 text-slate-300" />
          <p className="text-slate-500 font-medium">Nenhuma ficha cadastrada. Sem ficha, a IA usa só o manual da campanha, como hoje.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {products.map(p => {
            const camp = campaigns.find(c => c.id === p.campaign_id)
            const active = isSheetActive(p) && !!p.campaign_id
            return (
              <div key={p.id} className="bg-white border border-slate-200 p-6 rounded-2xl shadow-sm hover:border-emerald-300 transition-all">
                <div className="flex justify-between items-start mb-4">
                  <div>
                    <h3 className="text-xl font-black text-slate-900">{p.name}</h3>
                    <div className="flex flex-wrap gap-2 mt-1.5">
                      <span className="text-xs bg-slate-100 text-slate-700 border border-slate-200 font-semibold px-2.5 py-1 rounded-full">{PRODUCT_STATUS_LABELS[p.status]}</span>
                      <span className="text-xs bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold px-2.5 py-1 rounded-full">Campanha: {camp?.name || 'nenhuma'}</span>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => openEdit(p)} className="p-2 text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 rounded-lg"><Edit3 size={18} /></button>
                    <button onClick={() => handleDelete(p)} className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg"><Trash2 size={18} /></button>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2 text-sm">
                  <div className="bg-slate-50 p-3 rounded-xl border border-slate-200"><p className="text-[10px] uppercase text-slate-500 font-bold">Preço</p><p className="font-semibold text-slate-800">{formatBRL(p.regular_price ?? p.promo_price) || '—'}</p>{isPromoActive(p) && p.regular_price !== null && <p className="text-[10px] text-emerald-700 font-semibold">promo {formatBRL(p.promo_price)}{p.promo_rule === 'anunciada' ? ' (anunciada)' : ' (se pedir)'}</p>}</div>
                  <div className="bg-slate-50 p-3 rounded-xl border border-slate-200"><p className="text-[10px] uppercase text-slate-500 font-bold">Custo</p><p className="font-semibold text-slate-800">{formatBRL(p.cost) || '—'}</p></div>
                  <div className="bg-slate-50 p-3 rounded-xl border border-slate-200"><p className="text-[10px] uppercase text-slate-500 font-bold">Ofertas</p><p className="font-semibold text-slate-800">{(p.offers || []).length}</p></div>
                </div>
                {(p.sizes || p.colors) && (
                  <p className="mt-3 text-xs text-slate-600">
                    {p.sizes && <><span className="font-bold">Tamanhos:</span> {p.sizes}</>}
                    {p.sizes && p.colors && ' · '}
                    {p.colors && <><span className="font-bold">Cores:</span> {p.colors}</>}
                  </p>
                )}
                <div className={`mt-4 flex items-center gap-2 text-xs p-2.5 rounded-xl border font-semibold ${active ? 'text-emerald-700 bg-emerald-50 border-emerald-200' : 'text-slate-500 bg-slate-50 border-slate-200'}`}>
                  <AlertCircle size={14} />
                  <span>{active ? 'A IA usa esta ficha na campanha ligada.' : 'Fora do atendimento (sem campanha, desmarcada ou encerrada).'}</span>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
