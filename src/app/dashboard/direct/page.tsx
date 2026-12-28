'use client'
import { Suspense, useEffect } from 'react'
import { useSearchParams } from 'next/navigation'
import { toast } from 'sonner'
import { PageShell, PageHeader } from '@/components/ui/page'
import { DirectCard } from './DirectCard'

const CONNECT_ERRORS: Record<string, string> = {
    config: 'A ligação com o Instagram ainda está sendo configurada. Tente mais tarde.',
    cancelado: 'A conexão com o Instagram foi cancelada.',
    sessao: 'A conexão demorou demais. Clique em "Ligar IA no Direct" de novo.',
    conexao: 'Não consegui conectar o Instagram. Confira se a conta é Profissional (Comercial ou Criador) e tente de novo.',
    direct_admin: 'A IA no Direct ainda não está liberada para a sua conta.',
    direct_permissao: 'Para a IA responder, deixe marcada a permissão de mensagens na tela do Instagram.',
    direct_outra: 'Essa conta do Instagram já está ligada em outra conta do CodControl.',
    direct: 'O Instagram conectou, mas não consegui ligar o Direct. Tente de novo.',
}

function Direct() {
    const params = useSearchParams()
    useEffect(() => {
        if (params.get('direct') === 'ligado') toast.success('IA no Direct ligada!')
        const err = params.get('erro')
        if (err) toast.error(CONNECT_ERRORS[err] || 'Não consegui conectar o Instagram.')
    }, [params])

    return (
        <PageShell>
            <PageHeader title="Direct do Instagram" description="A IA atende quem manda mensagem no Instagram da loja." />
            <DirectCard />
        </PageShell>
    )
}

export default function DirectPage() {
    return <Suspense fallback={null}><Direct /></Suspense>
}
