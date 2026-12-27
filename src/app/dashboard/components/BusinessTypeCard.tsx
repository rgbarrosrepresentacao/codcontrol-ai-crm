'use client'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { toast } from 'sonner'
import { Truck, Link2, MessagesSquare, PenLine, Loader2 } from 'lucide-react'
import { supabase } from '@/lib/supabase'

const OPTIONS = [
    { value: 'orcamento', icon: MessagesSquare, title: 'Por orçamento ou atendimento', hint: 'Serviço, gráfica, clínica, salão, loja, oficina... A IA tira as dúvidas e junta o que você precisa para passar o preço.' },
    { value: 'entrega', icon: Truck, title: 'Entrega e pagamento na entrega', hint: 'Logzz ou outra transportadora. A IA pega o CEP e o endereço e fecha o pedido.' },
    { value: 'link', icon: Link2, title: 'Link de pagamento', hint: 'Kiwify, Hotmart, Cakto... A IA tira as dúvidas e manda o link para pagar.' },
    { value: 'livre', icon: PenLine, title: 'Do meu jeito', hint: 'Correios, paga depois, retirada no local... Você escreve como vende e a IA segue.' },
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
        if (value === 'livre') {
            toast.success('Pronto! Agora escreva nas instruções como você vende.')
            router.push('/dashboard/ia')
            return
        }
        toast.success('Pronto! Agora cadastre seu produto ou serviço para a IA aprender.')
        router.push('/dashboard/produtos?novo=1')
    }

    return (
        <section className="bg-white border border-emerald-200 rounded-xl p-5 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
            <h2 className="font-semibold text-[15px] text-slate-900">Como você vende?</h2>
            <p className="text-xs text-slate-500 mb-4">Responda uma vez só. A IA passa a atender do jeito do seu negócio. Dá para mudar depois em Atendente IA ou em cada produto.</p>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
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
            <p className="text-xs text-slate-500 mt-4">
                Prefere começar pronto?{' '}
                <Link href="/dashboard/ia/modelos" className="font-medium text-emerald-700 hover:underline">Use um modelo de loja, salão, clínica ou gráfica</Link>.
            </p>
        </section>
    )
}

/** Troca de "Como você vende?" na tela Atendente IA (o valor salvo na conta). */
export function SaleModePicker({ value, saving, onChoose }: { value: string | null; saving: string | null; onChoose: (value: string) => void }) {
    return (
        <div>
            <div className="grid sm:grid-cols-2 gap-2">
                {OPTIONS.map(o => {
                    const selected = value === o.value
                    return (
                        <button key={o.value} type="button" disabled={!!saving} aria-pressed={selected} onClick={() => { if (!selected) onChoose(o.value) }}
                            className={`text-left p-3 rounded-lg border transition disabled:opacity-60 ${selected ? 'border-emerald-500 bg-emerald-50' : 'border-slate-200 hover:bg-slate-50'}`}>
                            <div className="flex items-center gap-2 mb-0.5">
                                {saving === o.value ? <Loader2 className="w-4 h-4 animate-spin text-emerald-600" /> : <o.icon className="w-4 h-4 text-emerald-600" />}
                                <span className="text-sm font-medium text-slate-800">{o.title}</span>
                            </div>
                            <span className="block text-xs text-slate-500">{o.hint}</span>
                        </button>
                    )
                })}
            </div>
        </div>
    )
}

/** Modelo para quem escolheu "Do meu jeito" escrever o roteiro sem esquecer nada. */
export const OWN_WAY_TEMPLATE = `COMO EU VENDO
- Como eu entrego:
- Como e quando o cliente paga:
- O que a IA deve pedir para fechar o pedido:
- O que a IA nunca deve pedir ou dizer:`

/** Carrega e salva "Como você vende?" da conta logada. */
export function useSaleMode() {
    const [value, setValue] = useState<string | null>(null)
    const [saving, setSaving] = useState<string | null>(null)
    const [ready, setReady] = useState(false)

    useEffect(() => {
        (async () => {
            const { data: { user } } = await supabase.auth.getUser()
            if (!user) return
            const { data, error } = await supabase.from('profiles').select('business_type').eq('id', user.id).maybeSingle()
            if (error) return
            setValue(data?.business_type ?? null)
            setReady(true)
        })()
    }, [])

    async function choose(next: string) {
        setSaving(next)
        const { data: { user } } = await supabase.auth.getUser()
        const { error } = user ? await supabase.from('profiles').update({ business_type: next }).eq('id', user.id) : { error: new Error('sem sessão') }
        setSaving(null)
        if (error) { toast.error('Não consegui salvar. Tente de novo.'); return }
        setValue(next)
        toast.success('Salvo! A IA já atende assim nas conversas sem ficha de produto.')
    }

    return { value, saving, ready, choose }
}
