import { Lock } from 'lucide-react'

/** O dono está sem acesso: o atendente espera (sem tela de planos, que é do dono). */
export function MemberBlocked({ ownerName }: { ownerName: string }) {
    return (
        <div className="flex min-h-full items-center justify-center p-6">
            <div className="bg-white border border-slate-200 rounded-2xl p-8 max-w-md text-center shadow-sm">
                <div className="w-14 h-14 mx-auto mb-4 rounded-full bg-amber-50 border border-amber-100 flex items-center justify-center">
                    <Lock className="w-7 h-7 text-amber-500" />
                </div>
                <h2 className="text-xl font-semibold text-slate-900 mb-2">Acesso pausado</h2>
                <p className="text-sm text-slate-500">
                    A conta de {ownerName} está sem plano ativo. Fale com quem te convidou; quando ela voltar, seu acesso volta junto.
                </p>
            </div>
        </div>
    )
}
