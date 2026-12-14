import { PageShell, PageHeader } from '@/components/ui/page'
import { VigiaCard } from '../components/VigiaCard'

export const dynamic = 'force-dynamic'

/** Conta → "Vigia e avisos": cada pessoa liga o que quiser. Tudo começa desligado. */
export default function VigiaPage() {
    return (
        <PageShell>
            <PageHeader
                title="Vigia e avisos"
                description="O CodControl confere o seu CRM de 5 em 5 minutos e te avisa no WhatsApp e no celular quando algo quebrar. Também manda um resumo de ontem todo dia. Tudo começa desligado: ligue o que quiser."
            />
            <VigiaCard standalone />
        </PageShell>
    )
}
