'use client'
import Link from 'next/link'
import Image from 'next/image'
import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Play, ShieldCheck, Sparkles, Truck, Mic, MessageCircle } from 'lucide-react'
import { COMPLETE_PLAN } from '@/lib/offers'

const SIGNUP = '/register?plan=completo'

export function LandingNav() {
    const [scrolled, setScrolled] = useState(false)
    useEffect(() => {
        const on = () => setScrolled(window.scrollY > 24)
        on()
        window.addEventListener('scroll', on, { passive: true })
        return () => window.removeEventListener('scroll', on)
    }, [])
    return (
        <header className={`fixed inset-x-0 top-0 z-50 transition-all duration-500 ${scrolled ? 'bg-[#03130d]/85 backdrop-blur-xl border-b border-[var(--lp-line)]' : 'bg-transparent'}`}>
            <nav className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6">
                <Link href="/" className="flex items-center gap-2.5" aria-label="CodControl AI, página inicial">
                    <Image src="/logo.png" alt="" width={32} height={32} className="rounded-lg" priority />
                    <span className="lp-display text-lg font-bold text-white">CodControl <span className="text-[var(--lp-mint)]">AI</span></span>
                </Link>
                <div className="hidden items-center gap-8 text-sm font-medium text-[var(--lp-on-dark-soft)] lg:flex">
                    <a href="#demo" className="transition-colors hover:text-white">Como funciona</a>
                    <a href="#claude" className="transition-colors hover:text-white">Claude</a>
                    <a href="#recursos" className="transition-colors hover:text-white">Recursos</a>
                    <a href="#planos" className="transition-colors hover:text-white">Preço</a>
                    <a href="#faq" className="transition-colors hover:text-white">Dúvidas</a>
                </div>
                <div className="flex items-center gap-2 sm:gap-4">
                    <Link href="/login" className="px-2 text-sm font-semibold text-white/80 transition-colors hover:text-white">Entrar</Link>
                    <Link href={SIGNUP} className="rounded-full bg-[var(--lp-emerald)] px-4 py-2 text-sm font-bold text-[var(--lp-ink)] transition-transform hover:scale-[1.03] active:scale-95 sm:px-5">
                        Testar grátis
                    </Link>
                </div>
            </nav>
        </header>
    )
}

/* ─── Vídeo de apresentação do topo (Camila, 40 s) ────────────────────────── */

function HeroVideo() {
    const video = useRef<HTMLVideoElement>(null)
    const [started, setStarted] = useState(false)
    const play = () => {
        setStarted(true)
        video.current?.play().catch(() => { /* os controles ficam à mostra para tocar */ })
    }

    return (
        <figure className="mx-auto w-full max-w-[300px] sm:max-w-[340px]">
            <div className="rounded-[38px] border border-[var(--lp-line-strong)] bg-[#0a1f18] p-2.5 shadow-[0_40px_120px_-30px_rgba(16,185,129,0.45)]">
                <div className="relative overflow-hidden rounded-[30px] bg-black">
                    {/* preload="none": o vídeo só é baixado quando a pessoa aperta o play */}
                    <video
                        ref={video}
                        className="block aspect-[9/16] w-full"
                        src="/videos/camila-apresentacao.mp4"
                        poster="/videos/camila-apresentacao-capa.jpg"
                        preload="none"
                        playsInline
                        controls={started}
                        onPlay={() => setStarted(true)}
                        aria-label="Vídeo de apresentação do CodControl AI com a Camila"
                    />
                    {!started && (
                        <button type="button" onClick={play} aria-label="Assistir ao vídeo de 40 segundos, com som" className="group absolute inset-0 flex cursor-pointer items-center justify-center">
                            <span className="flex h-20 w-20 items-center justify-center rounded-full bg-[var(--lp-emerald)] text-[var(--lp-ink)] shadow-[0_18px_50px_-8px_rgba(0,0,0,0.65)] transition-transform group-hover:scale-110 group-active:scale-95">
                                <Play className="h-8 w-8 translate-x-0.5 fill-current" />
                            </span>
                        </button>
                    )}
                </div>
            </div>
            <figcaption className="mt-3 text-center text-xs text-[var(--lp-on-dark-soft)]/80">A Camila é uma inteligência artificial · conversas simuladas</figcaption>
        </figure>
    )
}

export function Hero() {
    return (
        <section className="lp-dark relative overflow-hidden pb-20 pt-28 sm:pb-28 sm:pt-36">
            <div className="lp-glow left-[-10%] top-[-10%] h-[520px] w-[520px] bg-[var(--lp-emerald)]/25" />
            <div className="lp-glow bottom-[-20%] right-[-5%] h-[420px] w-[420px] bg-[var(--lp-gold)]/10" />
            {/* no celular o vídeo vem logo abaixo do título; no computador fica ao lado do texto */}
            <div className="relative mx-auto grid max-w-7xl content-center px-4 sm:px-6 lg:grid-cols-[1.05fr_1fr] lg:gap-x-14">
                <div className="text-left lg:col-start-1 lg:row-start-1 lg:self-end">
                    <p className="inline-flex items-center gap-2 rounded-full border border-[var(--lp-line-strong)] bg-white/5 px-3.5 py-1.5 text-xs font-semibold text-[var(--lp-mint)]">
                        <MessageCircle className="h-3.5 w-3.5" /> Para qualquer negócio que vende pelo WhatsApp
                    </p>
                    <h1 className="lp-display mt-6 text-[2.75rem] font-extrabold leading-[0.98] text-white sm:text-6xl lg:text-[4.4rem]">
                        Do “oi” no WhatsApp à venda fechada.{' '}
                        <span className="bg-gradient-to-r from-[var(--lp-mint)] via-[var(--lp-emerald)] to-[var(--lp-gold)] bg-clip-text text-transparent">No automático.</span>
                    </h1>
                </div>

                <div className="mt-9 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:mt-0 lg:self-start">
                    <HeroVideo />
                </div>

                <div className="text-left lg:col-start-1 lg:row-start-2 lg:self-start">
                    <p className="mt-6 max-w-xl text-lg leading-relaxed text-[var(--lp-on-dark-soft)]">
                        A Camila, sua atendente com IA, responde na hora, 24 horas por dia. Ela fecha o pedido, manda o link de pagamento ou junta tudo para o seu orçamento:
                        serve para loja, serviço, gráfica, clínica, produto digital e quem vende com pagamento na entrega (com a Logzz).
                        Você vê o lucro de cada anúncio — e ainda conversa com o seu negócio pelo <a href="#claude" className="font-semibold text-white underline decoration-[var(--lp-gold)] decoration-2 underline-offset-4">Claude</a>.
                    </p>
                    <div className="mt-9 flex flex-col gap-3 sm:flex-row sm:items-center">
                        <Link href={SIGNUP} className="group inline-flex items-center justify-center gap-2 rounded-2xl bg-[var(--lp-emerald)] px-7 py-4 text-base font-bold text-[var(--lp-ink)] shadow-[0_18px_50px_-12px_rgba(16,185,129,0.7)] transition-transform hover:scale-[1.03] active:scale-95">
                            Testar 7 dias grátis <ArrowRight className="h-5 w-5 transition-transform group-hover:translate-x-1" />
                        </Link>
                        <a href="#demo" className="inline-flex items-center justify-center gap-2.5 rounded-2xl border border-[var(--lp-line-strong)] px-6 py-4 text-base font-semibold text-white transition-colors hover:bg-white/5">
                            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10"><Play className="h-3.5 w-3.5 fill-current" /></span>
                            Ver em câmera lenta
                        </a>
                    </div>
                    <p className="mt-4 text-sm text-[var(--lp-on-dark-soft)]">
                        Sem cartão para testar · depois, {COMPLETE_PLAN.price}{COMPLETE_PLAN.period} com tudo liberado
                    </p>
                    <ul className="mt-8 flex flex-wrap gap-2.5 text-xs font-semibold text-white/85">
                        {[
                            { icon: ShieldCheck, t: 'API Oficial da Meta' },
                            { icon: Sparkles, t: 'Conecta com o Claude' },
                            { icon: Truck, t: 'Logzz, link ou orçamento' },
                            { icon: Mic, t: 'Responde por áudio' },
                        ].map(({ icon: I, t }) => (
                            <li key={t} className="inline-flex items-center gap-1.5 rounded-full border border-[var(--lp-line)] bg-white/[0.04] px-3 py-1.5"><I className="h-3.5 w-3.5 text-[var(--lp-mint)]" />{t}</li>
                        ))}
                    </ul>
                </div>
            </div>
        </section>
    )
}
