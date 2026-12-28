import type { Metadata } from 'next'
import { Bricolage_Grotesque } from 'next/font/google'
import Image from 'next/image'
import Link from 'next/link'
import '../landing.css'
import { AFFILIATE_INVITE_URL, COMPLETE_PLAN } from '@/lib/offers'
import { LinkGenerator } from './LinkGenerator'

const display = Bricolage_Grotesque({ subsets: ['latin'], variable: '--font-display', display: 'swap' })

export const metadata: Metadata = {
    title: 'Seja afiliado do CodControl',
    description: 'Indique o CodControl pela Kiwify. Quem entra pelo seu link testa 7 dias grátis.',
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
    return (
        <li className="rounded-2xl border border-black/10 bg-white p-5">
            <p className="flex items-center gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--lp-emerald)] text-sm font-extrabold text-[var(--lp-ink)]">{n}</span>
                <span className="lp-display text-lg font-bold">{title}</span>
            </p>
            <div className="mt-3 text-[15px] leading-relaxed">{children}</div>
        </li>
    )
}

export default function AfiliadosPage() {
    return (
        <main className={`lp ${display.variable} min-h-screen`}>
            <header className="bg-[var(--lp-ink)] px-4 py-10 text-[var(--lp-on-dark)]">
                <div className="mx-auto max-w-2xl">
                    <div className="flex items-center justify-between">
                        <Link href="/" className="flex items-center gap-2.5">
                            <Image src="/logo.png" alt="" width={32} height={32} className="rounded-lg" />
                            <span className="lp-display text-lg font-bold text-white">CodControl <span className="text-[var(--lp-mint)]">AI</span></span>
                        </Link>
                        <Link href="/login" className="text-sm font-semibold text-white/80 hover:text-white">Entrar</Link>
                    </div>
                    <p className="mt-10 text-xs font-bold uppercase tracking-widest text-[var(--lp-mint)]">Programa de afiliados</p>
                    <h1 className="lp-display mt-2 text-4xl font-extrabold text-white">Indique o CodControl e ganhe comissão</h1>
                    <p className="mt-4 text-[var(--lp-on-dark-soft)]">
                        Quem entra pelo seu link testa {COMPLETE_PLAN.trialDays} dias grátis. Quando assinar por {COMPLETE_PLAN.price} por mês, a Kiwify paga a sua comissão, e paga de novo a cada renovação.
                    </p>
                </div>
            </header>

            <div className="mx-auto max-w-2xl px-4 py-10 text-[var(--lp-text)]">
                <ol className="space-y-4">
                    <Step n={1} title="Peça para ser afiliado">
                        <p>O pedido é feito na Kiwify e passa pela nossa aprovação.</p>
                        <a
                            href={AFFILIATE_INVITE_URL}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-3 inline-flex rounded-full bg-[var(--lp-ink)] px-5 py-2.5 text-sm font-bold text-white"
                        >
                            Pedir na Kiwify
                        </a>
                    </Step>
                    <Step n={2} title="Copie o seu link na Kiwify">
                        <p>Depois de aprovado, abra <b>Produtos → Minhas afiliações</b>, toque nos três pontinhos do CodControl CRM AI e em <b>Ver links</b>.</p>
                    </Step>
                    <Step n={3} title="Pegue o link com o teste grátis">
                        <LinkGenerator />
                    </Step>
                    <Step n={4} title="Divulgue">
                        <p>Use o seu link em vídeos, posts e conversas.</p>
                    </Step>
                </ol>

                <h2 className="lp-display mt-10 text-xl font-bold">Como a indicação vale</h2>
                <ul className="mt-3 list-disc space-y-1 pl-5 text-[15px] leading-relaxed">
                    <li>Vale o último link de afiliado em que a pessoa tocou.</li>
                    <li>A indicação fica guardada no aparelho em que ela tocou no link. Quando ela cria a conta ali, passa a ficar na conta.</li>
                    <li>A comissão e o pagamento são feitos pela Kiwify, pelas regras do programa.</li>
                    <li>Não vale enviar spam nem prometer ganhos.</li>
                </ul>
                <p className="mt-8 text-sm"><Link href="/" className="font-semibold underline">Conhecer o CodControl</Link></p>
            </div>
        </main>
    )
}
