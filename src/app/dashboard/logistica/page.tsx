import Link from 'next/link'
import { Truck, ArrowRight } from 'lucide-react'

/**
 * O antigo menu Logística (regras soltas de cidade/CEP) nunca foi ligado ao
 * atendimento. A área de entrega agora fica na ficha de cada produto, como na
 * Logzz, e a IA confere o CEP da cliente nos Correios.
 */
export default function LogisticaPage() {
  return (
    <div className="p-8 max-w-2xl">
      <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm text-slate-900">
        <div className="flex items-center gap-3 mb-3">
          <Truck className="text-emerald-600" size={24} />
          <h1 className="text-2xl font-black tracking-tight">A área de entrega mudou de lugar</h1>
        </div>
        <p className="text-slate-600 text-sm mb-4">
          Agora as cidades onde a Logzz entrega ficam na <strong>ficha de cada produto</strong>, no campo
          &quot;Cidades onde a Logzz entrega este produto&quot;. Quando a cliente passa o CEP, a IA confere nos Correios
          e, se a cidade não for atendida, avisa com gentileza e o lead vai para &quot;Perdido&quot; no Kanban.
        </p>
        <Link href="/dashboard/produtos" className="inline-flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-4 py-2.5 rounded-xl text-sm">
          Ir para Produtos <ArrowRight size={16} />
        </Link>
      </div>
    </div>
  )
}
