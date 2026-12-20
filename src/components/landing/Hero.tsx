'use client'
import Link from 'next/link'
import Image from 'next/image'
import { useEffect, useState } from 'react'
import { ArrowRight, Play, ShieldCheck, Sparkles, Truck, Mic, CheckCheck, BellRing, MessageCircle } from 'lucide-react'
import { COMPLETE_PLAN } from '@/lib/offers'
import { useInView, useReducedMotion, useTimeline } from './motion'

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

/* ─── Demonstração do topo: conversa da Camila virando pedido ─────────────── */

type Msg = { at: number; from: 'cliente' | 'camila'; text: string; audio?: boolean }
const MSGS: Msg[] = [
    { at: 1, from: 'cliente', text: 'Oi! Vi o anúncio do Body Modelador. Quanto custa?' },
    { at: 3, from: 'camila', text: 'Oi, Ana! 😊 Sai por R$ 197 e você só paga quando receber, direto ao entregador.' },
    { at: 4, from: 'cliente', text: '', audio: true },
    { at: 6, from: 'camila', text: 'Entendi seu áudio! Tem do P ao GG. Me manda seu nome e o CEP que eu confiro a entrega 📦' },
    { at: 7, from: 'cliente', text: 'Ana Paula Souza, CEP 65000-000' },
    { at: 9, from: 'camila', text: 'Entrega confirmada para sexta-feira! ✅ Seu pedido está feito.' },
]
const TYPING_AT = [2, 5, 8]
const HERO_STEPS = [700, 1700, 1800, 2700, 1800, 1700, 2800, 1800, 1600, 1900, 2300, 5200]

function HeroDemo() {
    const reduced = useReducedMotion()
    const { ref, inView } = useInView<HTMLDivElement>(0.25)
    const [step] = useTimeline(HERO_STEPS, inView, reduced)
    const visible = MSGS.filter(m => step >= m.at)
    const typing = TYPING_AT.includes(step)
    const showTicket = step >= 10
    const showStamp = step >= 11

    return (
        <div ref={ref} className="relative mx-auto h-[470px] w-full max-w-[460px] select-none sm:h-[580px]" aria-label="Simulação: a Camila atende uma cliente no WhatsApp e o pedido é confirmado">
            {/* aviso de venda para o dono */}
            {showStamp && (
                <div className="lp-toast absolute right-0 top-0 z-30 flex w-[250px] items-center gap-3 rounded-2xl border border-[var(--lp-line-strong)] bg-[#0b2a20]/95 p-3 shadow-2xl backdrop-blur sm:right-[-8px]">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--lp-gold)] text-[var(--lp-ink)]"><BellRing className="h-4 w-4" /></span>
                    <div className="min-w-0 text-left">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--lp-gold-soft)]">Venda nova · no seu WhatsApp</p>
                        <p className="truncate text-sm font-semibold text-white">Body Modelador · R$ 197,00</p>
                    </div>
                </div>
            )}

            {/* celular */}
            <div className="absolute left-0 top-8 z-10 w-[268px] rounded-[38px] border border-[var(--lp-line-strong)] bg-[#0a1f18] p-2.5 shadow-[0_40px_120px_-30px_rgba(16,185,129,0.45)] sm:w-[290px]">
                <div className="overflow-hidden rounded-[30px] bg-[#0f1a16]">
                    <div className="flex items-center gap-2.5 border-b border-white/5 bg-[#12352a] px-4 py-3">
                        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--lp-emerald)] text-xs font-black text-[var(--lp-ink)]">C</span>
                        <div className="text-left leading-tight">
                            <p className="text-sm font-semibold text-white">Camila · IA</p>
                            <p className="text-[11px] text-[var(--lp-mint)]">{typing ? 'digitando…' : 'online agora'}</p>
                        </div>
                    </div>
                    <div className="flex h-[350px] flex-col justify-end gap-2 overflow-hidden px-3 pb-4 pt-3 sm:h-[440px]">
                        {visible.map((m, i) => (
                            <div key={`${m.at}-${i}`} className={`lp-msg flex ${m.from === 'cliente' ? 'justify-end' : 'justify-start'}`}>
                                {m.audio ? (
                                    <div className="flex items-center gap-2 rounded-2xl rounded-br-md bg-[#1f5f49] px-3 py-2.5 text-[var(--lp-mint)]">
                                        <Mic className="h-3.5 w-3.5" />
                                        <span className="lp-wave flex h-5 items-center gap-[3px]" aria-hidden>
                                            {[10, 16, 8, 18, 12, 6, 15, 9, 14, 7].map((h, k) => <i key={k} style={{ height: h, animationDelay: `${k * 90}ms` }} />)}
                                        </span>
                                        <span className="text-[11px] text-white/70">0:06</span>
                                    </div>
                                ) : (
                                    <p className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-left text-[13px] leading-snug ${m.from === 'cliente' ? 'rounded-br-md bg-[#1f5f49] text-white' : 'rounded-bl-md bg-[#1d2a25] text-[#e5efe9]'}`}>
                                        {m.text}
                                        {m.from === 'cliente' && <CheckCheck className="ml-1 inline h-3.5 w-3.5 text-[var(--lp-mint)]" />}
                                    </p>
                                )}
                            </div>
                        ))}
                        {typing && (
                            <div className="lp-msg flex justify-start">
                                <span className="lp-typing flex gap-1 rounded-2xl rounded-bl-md bg-[#1d2a25] px-4 py-3 text-[var(--lp-mint)]" aria-hidden><span /><span /><span /></span>
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* comprovante do pedido */}
            {showTicket && (
                <div className="lp-ticket absolute bottom-2 right-0 z-20 w-[214px] rounded-2xl bg-[#fbfaf5] p-4 text-left text-[var(--lp-text)] shadow-[0_30px_80px_-20px_rgba(0,0,0,0.6)] sm:bottom-6 sm:w-[236px]">
                    <div className="flex items-center justify-between border-b border-dashed border-black/15 pb-2">
                        <span className="lp-mono text-[11px] font-semibold tracking-wider text-black/50">PEDIDO #1043</span>
                        <Truck className="h-4 w-4 text-[var(--lp-emerald-deep)]" />
                    </div>
                    <dl className="mt-2 space-y-1.5 text-[12px]">
                        {[
                            ['Cliente', 'Ana Paula'],
                            ['Produto', 'Body Modelador'],
                            ['Valor', 'R$ 197,00'],
                            ['Pagamento', 'Na entrega'],
                            ['Entrega', 'Sexta-feira'],
                        ].map(([k, v]) => (
                            <div key={k} className="flex justify-between gap-2"><dt className="text-black/50">{k}</dt><dd className="font-semibold">{v}</dd></div>
                        ))}
                    </dl>
                    {showStamp && (
                        <span className="lp-stamp absolute -right-3 -top-4 rounded-md border-[3px] border-[var(--lp-emerald-deep)] bg-[#fbfaf5]/90 px-2 py-1 text-[11px] font-black uppercase tracking-wider text-[var(--lp-emerald-deep)]">
                            Pedido confirmado
                        </span>
                    )}
                </div>
            )}
        </div>
    )
}

export function Hero() {
    return (
        <section className="lp-dark relative overflow-hidden pb-20 pt-28 sm:pb-28 sm:pt-36">
            <div className="lp-glow left-[-10%] top-[-10%] h-[520px] w-[520px] bg-[var(--lp-emerald)]/25" />
            <div className="lp-glow bottom-[-20%] right-[-5%] h-[420px] w-[420px] bg-[var(--lp-gold)]/10" />
            <div className="relative mx-auto grid max-w-7xl items-center gap-14 px-4 sm:px-6 lg:grid-cols-[1.05fr_1fr]">
                <div className="text-left">
                    <p className="inline-flex items-center gap-2 rounded-full border border-[var(--lp-line-strong)] bg-white/5 px-3.5 py-1.5 text-xs font-semibold text-[var(--lp-mint)]">
                        <MessageCircle className="h-3.5 w-3.5" /> Para qualquer negócio que vende pelo WhatsApp
                    </p>
                    <h1 className="lp-display mt-6 text-[2.75rem] font-extrabold leading-[0.98] text-white sm:text-6xl lg:text-[4.4rem]">
                        Do “oi” no WhatsApp à venda fechada.{' '}
                        <span className="bg-gradient-to-r from-[var(--lp-mint)] via-[var(--lp-emerald)] to-[var(--lp-gold)] bg-clip-text text-transparent">No automático.</span>
                    </h1>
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
                <div>
                    <HeroDemo />
                    <p className="mt-3 text-center text-xs text-[var(--lp-on-dark-soft)]/80">Simulação de um atendimento da Camila</p>
                </div>
            </div>
        </section>
    )
}
