
'use client'
import { useState, useEffect } from 'react'
import { supabase } from '@/lib/supabase'
import { logzzApi } from '@/lib/logzz'
import { toast } from 'sonner'
import { cardClass, buttonClass } from '@/components/ui/page'
import { Package, Save, Loader2, Plus, Trash2, ExternalLink, ShieldCheck, ShoppingBag, Info, ShieldAlert } from 'lucide-react'

interface LogzzConfigData {
  id?: string
  api_key: string
  is_active: boolean
}

interface LogzzProductMapping {
  id?: string
  product_name_crm: string
  logzz_product_code: string
  logzz_offer_hash?: string
  price?: number
}

export default function LogzzConfig() {
  const [config, setConfig] = useState<LogzzConfigData>({ api_key: '', is_active: false })
  const [products, setProducts] = useState<LogzzProductMapping[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [showKey, setShowKey] = useState(false)
  const [showAddProduct, setShowAddProduct] = useState(false)
  const [newProduct, setNewProduct] = useState<LogzzProductMapping>({
    product_name_crm: '',
    logzz_product_code: '',
  })
  const [logzzProductsList, setLogzzProductsList] = useState<any[]>([])
  const [loadingLogzzProducts, setLoadingLogzzProducts] = useState(false)

  useEffect(() => {
    loadData()
  }, [])

  async function loadData() {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return

    const [configRes, productsRes] = await Promise.all([
      supabase.from('logzz_configurations').select('*').eq('user_id', user.id).single(),
      supabase.from('logzz_products').select('*').eq('user_id', user.id)
    ])

    if (configRes.data) setConfig(configRes.data)
    if (productsRes.data) setProducts(productsRes.data)
    setLoading(false)
  }

  async function handleSaveConfig() {
    if (!config.api_key.trim()) {
      toast.error('Insira a API Key da Logzz antes de salvar')
      return
    }
    setSaving(true)
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) { setSaving(false); return }

    const payload = {
      user_id: user.id,
      api_key: config.api_key.trim(),
      is_active: config.is_active,
      updated_at: new Date().toISOString()
    }

    // Usamos upsert com onConflict user_id para evitar erro de UNIQUE constraint
    const { error } = await supabase
      .from('logzz_configurations')
      .upsert(payload, { onConflict: 'user_id' })

    if (error) {
      console.error('Erro Logzz config:', error)
      toast.error(`Erro ao salvar: ${error.message}`)
    } else {
      toast.success('Configuração Logzz salva!')
      loadData()
    }
    setSaving(false)
  }

  async function handleAddProduct() {
      if (!newProduct.product_name_crm || !newProduct.logzz_product_code) {
          toast.error('Preencha os campos obrigatórios')
          return
      }

      setSaving(true)
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return

      const { error } = await supabase.from('logzz_products').insert({
          ...newProduct,
          user_id: user.id
      })

      if (error) {
          toast.error('Erro ao mapear produto')
      } else {
          toast.success('Produto mapeado com sucesso!')
          setShowAddProduct(false)
          setNewProduct({ product_name_crm: '', logzz_product_code: '' })
          loadData()
      }
      setSaving(false)
  }

  async function handleDeleteProduct(id: string) {
      const { error } = await supabase.from('logzz_products').delete().eq('id', id)
      if (error) toast.error('Erro ao remover')
      else {
          setProducts(products.filter(p => p.id !== id))
          toast.success('Mapeamento removido')
      }
  }

  async function fetchLogzzProducts() {
      if (!config.api_key) {
          toast.error('Insira sua API Key primeiro')
          return
      }
      setLoadingLogzzProducts(true)
      try {
          const data = await logzzApi.getProducts(config.api_key)
          // Na resposta da Logzz os produtos podem vir em 'producer', 'affiliate', etc.
          const all = [
              ...(data.data?.producer || []),
              ...(data.data?.affiliate || []),
              ...(data.data?.coproducer || [])
          ]
          setLogzzProductsList(all)
          if (all.length === 0) toast.info('Nenhum produto encontrado na sua conta Logzz')
      } catch (err) {
          toast.error('Erro ao buscar produtos na Logzz. Verifique sua chave.')
      } finally {
          setLoadingLogzzProducts(false)
      }
  }

  if (loading) return <div className="p-4 flex justify-center"><Loader2 className="animate-spin text-emerald-600" /></div>

  return (
    <div className="space-y-6">
      <div className={`${cardClass} p-5 sm:p-6`}>
        <div className="flex items-center justify-between gap-3 mb-4">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <ShieldCheck className="w-[18px] h-[18px] text-emerald-600" /> Integração Logzz
            </h2>
            <span className="text-xs font-medium text-slate-600 bg-slate-100 px-2 py-0.5 rounded-md">Só administrador</span>
        </div>

        <div className="space-y-4">
            <div>
                <label className="text-[13px] font-medium text-slate-700 mb-1.5 flex items-center justify-between">
                    Chave da API da Logzz
                    <a href="https://app.logzz.com.br/integracoes/api-tokens" target="_blank" rel="noopener noreferrer" className="text-xs text-emerald-700 hover:underline flex items-center gap-1">
                        Onde achar? <ExternalLink className="w-2.5 h-2.5" />
                    </a>
                </label>
                <div className="flex gap-2">
                    <input 
                        type={showKey ? 'text' : 'password'}
                        value={config.api_key}
                        onChange={e => setConfig({...config, api_key: e.target.value})}
                        placeholder="Ex: 123456|abcdef..."
                        className="flex-1 min-w-0 bg-slate-50 border border-slate-200 rounded-lg px-3 h-9 text-sm text-slate-900 focus:bg-white focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 outline-none font-mono"
                    />
                    <button onClick={() => setShowKey(!showKey)} className="px-3 border border-slate-200 text-slate-500 rounded-lg hover:bg-slate-50">
                        {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                </div>
            </div>

            <div className="flex items-center justify-between gap-3 p-4 bg-slate-50 rounded-lg">
                <div>
                    <h4 className="text-sm font-medium text-slate-900">Criar pedidos sozinho</h4>
                    <p className="text-xs text-slate-500 mt-0.5">Quando a IA fechar uma venda, o sistema criará o pedido na Logzz.</p>
                </div>
                <button 
                   onClick={() => setConfig({...config, is_active: !config.is_active})}
                   className={`w-11 h-6 rounded-full transition-colors relative shrink-0 ${config.is_active ? 'bg-emerald-600' : 'bg-slate-300'}`}
                >
                    <div className={`absolute top-1 w-4 h-4 bg-white rounded-full transition-all ${config.is_active ? 'right-1' : 'left-1'}`} />
                </button>
            </div>

            <button 
                onClick={handleSaveConfig}
                disabled={saving}
                className={`${buttonClass.primary} w-full h-10`}
            >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                Salvar integração Logzz
            </button>
        </div>
      </div>

      {(config.id || config.api_key) && (
        <div className={`${cardClass} p-5 sm:p-6`}>
            <div className="flex items-center justify-between gap-3 mb-5">
                <div>
                    <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                        <Package className="w-[18px] h-[18px] text-emerald-600" /> Produtos ligados à Logzz
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">Vincule os produtos da sua IA com os códigos da Logzz.</p>
                </div>
                <button 
                    onClick={() => {
                        setShowAddProduct(!showAddProduct);
                        if (!showAddProduct && logzzProductsList.length === 0) fetchLogzzProducts();
                    }}
                    title="Ligar produto" className={buttonClass.secondary}
                >
                    <Plus className="w-4 h-4" />
                </button>
            </div>

            {showAddProduct && (
                <div className="mb-5 p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                            <label className="block text-[13px] font-medium text-slate-700 mb-1.5">Nome do produto no CRM</label>
                            <input 
                                value={newProduct.product_name_crm}
                                onChange={e => setNewProduct({...newProduct, product_name_crm: e.target.value})}
                                placeholder="Ex: Liso Magico"
                                className="w-full bg-white border border-slate-200 rounded-lg px-3 h-9 text-sm text-slate-900 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 outline-none"
                            />
                        </div>
                        <div>
                            <label className="block text-[13px] font-medium text-slate-700 mb-1.5">Produto na Logzz</label>
                            <select 
                                value={newProduct.logzz_product_code}
                                onChange={e => {
                                    const selected = logzzProductsList.find(p => p.hash === e.target.value);
                                    setNewProduct({
                                        ...newProduct, 
                                        logzz_product_code: e.target.value,
                                        price: selected?.offers?.[0]?.price || 0
                                    });
                                }}
                                className="w-full bg-white border border-slate-200 rounded-lg px-3 h-9 text-sm text-slate-900 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 outline-none"
                            >
                                <option value="">Selecione o produto na Logzz</option>
                                {logzzProductsList.map(p => (
                                    <option key={p.hash} value={p.hash}>{p.name} ({p.hash})</option>
                                ))}
                            </select>
                        </div>
                    </div>
                    <div className="flex flex-wrap justify-between items-center gap-2 bg-white p-3 rounded-lg border border-slate-200">
                        <div className="flex items-center gap-2">
                            <ShieldAlert className="w-4 h-4 text-emerald-600" />
                            <span className="text-xs text-slate-500">Preço base: <b>R$ {newProduct.price || '0.00'}</b></span>
                        </div>
                        <div className="flex gap-2">
                            <button onClick={() => setShowAddProduct(false)} className="h-8 px-3 text-xs text-slate-500 hover:text-slate-800">Cancelar</button>
                            <button onClick={handleAddProduct} className={`${buttonClass.primary} h-8 text-xs`}>Ligar produto</button>
                        </div>
                    </div>
                </div>
            )}

            <div className="space-y-3">
                {products.length === 0 && !showAddProduct && (
                    <div className="text-center py-8 text-slate-400 flex flex-col items-center">
                        <ShoppingBag className="w-7 h-7 mb-2" />
                        <span className="text-sm">Nenhum produto ligado ainda.</span>
                    </div>
                )}
                {products.map(p => (
                    <div key={p.id} className="flex items-center justify-between gap-3 p-3.5 bg-white border border-slate-200 rounded-lg group hover:border-emerald-300 transition-colors">
                        <div className="flex items-center gap-3 min-w-0">
                            <div className="w-9 h-9 rounded-lg bg-emerald-50 flex items-center justify-center text-xs font-semibold text-emerald-700 shrink-0">
                                {p.product_name_crm.substring(0,2).toUpperCase()}
                            </div>
                            <div className="min-w-0">
                                <h4 className="text-sm font-medium text-slate-900 truncate">{p.product_name_crm}</h4>
                                <p className="text-xs text-slate-500 flex items-center gap-2">
                                    Código Logzz: <code className="bg-slate-100 px-1.5 py-0.5 rounded text-slate-700">{p.logzz_product_code}</code>
                                </p>
                            </div>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                            <div className="text-right hidden md:block">
                                <div className="text-sm font-medium text-slate-900">R$ {p.price || '--'}</div>
                                <div className="text-xs text-slate-500">pedido automático</div>
                            </div>
                            <button 
                                onClick={() => p.id && handleDeleteProduct(p.id)}
                                title="Remover" className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                            >
                                <Trash2 className="w-4 h-4" />
                            </button>
                        </div>
                    </div>
                ))}
            </div>

            <div className="mt-5 p-4 bg-slate-50 rounded-lg flex gap-3">
                <Info className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <p className="text-xs text-slate-600 leading-relaxed">
                    <b>Como funciona:</b> Quando a IA identificar que o cliente quer comprar o <b>[Nome no CRM]</b>, ela vai usar o <b>[Código Logzz]</b> correspondente para criar o pedido na sua conta Logzz. Se o preço for identificado na conversa, ele será usado; caso contrário, usaremos o preço do mapeamento.
                </p>
            </div>
        </div>
      )}
    </div>
  )
}

function Eye({ className }: { className?: string }) { return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" /></svg> }
function EyeOff({ className }: { className?: string }) { return <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l18 18" /></svg> }

