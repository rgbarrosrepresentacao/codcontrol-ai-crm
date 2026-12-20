'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Truck, Link2, MessagesSquare, Loader2 } from 'lucide-react'
import { supabase } from '@/lib/supabase'

const OPTIONS = [
    { value: 'orcamento', icon: MessagesSquare, title: 'Por orçamento ou atendimento', hint: 'Serviço, gráfica, clínica, salão, loja, oficina... A IA tira as dúvidas e junta o que você precisa para passar o preço.' },
    { value: 'entrega', icon: Truck, title: 'Entrega e pagamento na entrega', hint: 'Logzz ou outra transportadora. A IA pega o CEP e o endereço e fecha o pedido.' },
    { value: 'link', icon: Link2, title: 'Link de pagamento', hint: 'Kiwify, Hotmart, Cakto... A IA tira as dúvidas e manda o link para pagar.' },
] as const

/** Pergunta "Como você vende?" (aparece até a pessoa responder). */
export function BusinessTypeCard({ userId }: { userId: string }) {
    const router = useRouter()
    const [saving, setSaving] = useState<string | null>(null)

    async function choose(value: string) {
        setSaving(value)
        const { error } = await supabase.from('profiles').update({ business_type: value }).eq('id', userId)
        setSaving(null)
        if (error) { toast.error('Não consegui salvar. Tente de novo.'); return }
        toast.success('Pronto! Agora cadastre seu produto ou serviço para a IA aprender.')
        router.push('/dashboard/produtos?novo=1')
    }

    return (
        <section className="bg-white border border-emerald-200 rounded-xl p-5 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
            <h2 className="font-semibold text-[15px] text-slate-900">Como você vende?</h2>
            <p className="text-xs text-slate-500 mb-4">Responda uma vez só. A IA passa a atender do jeito do seu negócio. Dá para mudar depois em cada produto.</p>
            <div className="grid sm:grid-cols-3 gap-3">
                {OPTIONS.map(o => (
                    <button key={o.value} type="button" disabled={!!saving} onClick={() => choose(o.value)}
                        className="text-left p-4 rounded-lg border border-slate-200 hover:border-emerald-500 hover:bg-emerald-50 transition disabled:opacity-60">
                        <div className="flex items-center gap-2 mb-1">
                            {saving === o.value ? <Loader2 className="w-4 h-4 animate-spin text-emerald-600" /> : <o.icon className="w-4 h-4 text-emerald-600" />}
                            <span className="text-sm font-medium text-slate-800">{o.title}</span>
                        </div>
                        <span className="block text-xs text-slate-500">{o.hint}</span>
                    </button>
                ))}
            </div>
        </section>
    )
}
