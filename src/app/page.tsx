import type { Metadata } from 'next'
import { Bricolage_Grotesque, JetBrains_Mono } from 'next/font/google'
import './landing.css'
import { Hero, LandingNav } from '@/components/landing/Hero'
import { OrderTrail } from '@/components/landing/OrderTrail'
import { ClaudeSection } from '@/components/landing/ClaudeDemo'
import { FeatureStrip, FeatureBento, ValueStack, Pricing, Founder, Faq, FinalCta, LandingFooter, FloatingWhatsApp } from '@/components/landing/Sections'

const display = Bricolage_Grotesque({ subsets: ['latin'], variable: '--font-display', display: 'swap' })
const mono = JetBrains_Mono({ subsets: ['latin'], variable: '--font-mono', weight: ['400', '600'], display: 'swap' })

export const metadata: Metadata = {
    title: 'CodControl AI — Vendas com pagamento na entrega no automático',
    description:
        'A Camila, sua vendedora com IA, atende no WhatsApp, fecha o pedido, avisa a cliente da entrega com a Logzz e mostra o lucro de cada anúncio. Conecta com o Claude. 7 dias grátis.',
    openGraph: {
        title: 'CodControl AI — do “oi” no WhatsApp ao dinheiro na mão',
        description: 'Vendedora com IA, CRM, avisos de entrega, lucro por anúncio e conexão com o Claude. R$ 59,99/mês com tudo liberado.',
        type: 'website',
        locale: 'pt_BR',
    },
}

export default function LandingPage() {
    return (
        <main className={`lp ${display.variable} ${mono.variable}`}>
            <LandingNav />
            <Hero />
            <FeatureStrip />
            <OrderTrail />
            <ClaudeSection />
            <FeatureBento />
            <ValueStack />
            <Pricing />
            <Founder />
            <Faq />
            <FinalCta />
            <LandingFooter />
            <FloatingWhatsApp />
        </main>
    )
}
