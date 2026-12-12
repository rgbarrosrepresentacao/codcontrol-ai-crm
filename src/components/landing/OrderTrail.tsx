'use client'
import { Megaphone, MessageCircle, ClipboardCheck, BellRing, Truck, TrendingUp, Mic, Check, MapPin, CalendarClock, PackageCheck } from 'lucide-react'
import { Reveal, useInView, useReducedMotion, useTimeline } from './motion'

const STEP_MS = 4600

const STATIONS = [
    {
        icon: Megaphone, label: 'Anúncio',
        title: 'Ela sabe de qual anúncio a cliente veio',
        text: 'Cada conversa fica marcada com o anúncio de origem, e a Camila usa o roteiro de venda certo daquela campanha.',
    },
    {
        icon: MessageCircle, label: 'Atendimento',
        title: 'Resposta na hora, até de madrugada',
        text: 'A Camila conversa por texto ou por áudio, entende o áudio e a foto que a cliente manda e tira as dúvidas com o que você ensinou a ela.',
    },
    {
        icon: ClipboardCheck, label: 'Pedido',
        title: 'Pedido fechado sem erro de endereço',
        text: 'Ela pega nome, telefone e endereço, confere se o CEP está na sua área de entrega e confirma tudo com a cliente.',
    },
    {
        icon: BellRing, label: 'Aviso',
        title: 'Você fica sabendo na mesma hora',
        text: 'Cada venda chega no seu WhatsApp e no app do celular, com os dados prontos para lançar na Logzz.',
    },
    {
        icon: Truck, label: 'Entrega',
        title: 'A cliente é avisada em cada etapa',
        text: 'Com a Logzz conectada, o pedido se atualiza sozinho e a cliente recebe: entrega agendada, dia da entrega e, se precisar, a remarcação.',
    },
    {
        icon: TrendingUp, label: 'Lucro',
        title: 'Lucro de verdade, anúncio por anúncio',
        text: 'Quanto cada anúncio gastou, quantas clientes compraram e quanto sobrou no bolso. E a Meta recebe o aviso de cada venda para achar mais compradoras.',
    },
] as const

const DURATIONS = STATIONS.map(() => STEP_MS)

function Stage({ index }: { index: number }) {
    const box = 'lp-msg rounded-2xl border border-black/[0.07] bg-white p-4 text-left shadow-sm'
    switch (index) {
        case 0:
            return (
                <div className="space-y-3">
                    <div className={box}>
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-black/45">Anúncio no Instagram</p>
                        <p className="mt-1 font-semibold">Body Modelador · Vídeo 3</p>
                    </div>
                    <div className={box} style={{ animationDelay: '600ms' }}>
                        <p className="text-sm">“Oi, vi o vídeo do body, ainda tem?”</p>
                        <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700"><Check className="h-3.5 w-3.5" /> Campanha reconhecida: Body Modelador</p>
                    </div>
                </div>
            )
        case 1:
            return (
                <div className="space-y-3">
                    <div className={`${box} flex items-center gap-3`}>
                        <Mic className="h-4 w-4 text-emerald-600" />
                        <span className="lp-wave flex h-6 items-center gap-[3px] text-emerald-600" aria-hidden>
                            {[10, 18, 9, 20, 13, 7, 16, 10, 18, 8, 14, 6].map((h, k) => <i key={k} style={{ height: h, animationDelay: `${k * 80}ms` }} />)}
                        </span>
                        <span className="text-xs text-black/45">02:14 da manhã</span>
                    </div>
                    <div className={box} style={{ animationDelay: '700ms' }}>
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-black/45">A Camila entendeu o áudio</p>
                        <p className="mt-1 text-sm">“Serve em quem veste 44?”</p>
                    </div>
                    <div className={`${box} border-emerald-200 bg-emerald-50`} style={{ animationDelay: '1500ms' }}>
                        <p className="text-sm text-emerald-900">Serve sim! Para 44, o ideal é o tamanho M. Quer que eu já separe o seu? 😊</p>
                    </div>
                </div>
            )
        case 2:
            return (
                <div className={box}>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-black/45">Dados do pedido</p>
                    <ul className="mt-3 space-y-2.5 text-sm">
                        {['Nome completo', 'Telefone', 'Endereço com número', 'Tamanho e quantidade'].map((t, i) => (
                            <li key={t} className="lp-msg flex items-center justify-between" style={{ animationDelay: `${300 + i * 450}ms` }}>
                                <span>{t}</span><Check className="h-4 w-4 text-emerald-600" />
                            </li>
                        ))}
                    </ul>
                    <p className="lp-msg mt-4 flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800" style={{ animationDelay: '2200ms' }}>
                        <MapPin className="h-4 w-4" /> CEP dentro da área de entrega
                    </p>
                </div>
            )
        case 3:
            return (
                <div className="space-y-3">
                    {[
                        { t: 'Venda nova! Body Modelador', s: 'Ana Paula · R$ 197,00 · pago na entrega' },
                        { t: 'Venda nova! Cinta Modeladora', s: 'Carla · R$ 147,00 · pago na entrega' },
                    ].map((n, i) => (
                        <div key={n.t} className={`${box} flex items-center gap-3`} style={{ animationDelay: `${i * 900}ms` }}>
                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-600"><BellRing className="h-5 w-5" /></span>
                            <div className="min-w-0">
                                <p className="truncate text-sm font-semibold">{n.t}</p>
                                <p className="truncate text-xs text-black/50">{n.s}</p>
                            </div>
                        </div>
                    ))}
                </div>
            )
        case 4:
            return (
                <div className={box}>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-black/45">Atualizado pela Logzz</p>
                    <ol className="mt-3 space-y-3">
                        {[
                            { i: CalendarClock, t: 'Entrega agendada para sexta', s: 'Mensagem enviada à cliente' },
                            { i: Truck, t: 'Hoje é o dia da entrega', s: 'Mensagem enviada à cliente' },
                            { i: PackageCheck, t: 'Entregue e pago', s: 'Pedido concluído no painel' },
                        ].map((r, k) => (
                            <li key={r.t} className="lp-msg flex items-start gap-3" style={{ animationDelay: `${300 + k * 800}ms` }}>
                                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700"><r.i className="h-4 w-4" /></span>
                                <div><p className="text-sm font-semibold">{r.t}</p><p className="text-xs text-black/50">{r.s}</p></div>
                            </li>
                        ))}
                    </ol>
                </div>
            )
        default:
            return (
                <div className={box}>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-black/45">Lucro por anúncio · exemplo</p>
                    <div className="mt-3 space-y-3">
                        {[
                            { n: 'Vídeo 3 · Body', w: '86%', v: 'Sobrou R$ 1.240' },
                            { n: 'Carrossel · Cinta', w: '54%', v: 'Sobrou R$ 610' },
                            { n: 'Vídeo 1 · Body', w: '18%', v: 'Deu prejuízo' },
                        ].map((r, k) => (
                            <div key={r.n} className="lp-msg" style={{ animationDelay: `${300 + k * 600}ms` }}>
                                <div className="flex justify-between text-xs"><span className="font-semibold">{r.n}</span><span className={k === 2 ? 'font-semibold text-red-600' : 'font-semibold text-emerald-700'}>{r.v}</span></div>
                                <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-black/[0.06]">
                                    <div className={`h-full rounded-full ${k === 2 ? 'bg-red-400' : 'bg-emerald-500'}`} style={{ width: r.w }} />
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )
    }
}

export function OrderTrail() {
    const reduced = useReducedMotion()
    const { ref, inView } = useInView<HTMLDivElement>(0.3)
    const [step, setStep] = useTimeline(DURATIONS, inView, reduced)
    const active = STATIONS[step]

    return (
        <section id="demo" className="relative scroll-mt-20 bg-[var(--lp-paper)] py-24 sm:py-32">
            <div className="mx-auto max-w-7xl px-4 sm:px-6">
                <Reveal className="max-w-3xl text-left">
                    <p className="text-sm font-bold uppercase tracking-[0.18em] text-[var(--lp-emerald-deep)]">A trilha do pedido</p>
                    <h2 className="lp-display mt-3 text-4xl font-extrabold leading-[1.02] sm:text-6xl">Veja, em câmera lenta, o que acontece com cada venda.</h2>
                    <p className="mt-5 text-lg text-[var(--lp-text-soft)]">Enquanto você cuida dos anúncios, o CodControl cuida do resto — do primeiro “oi” até o lucro no fim do mês.</p>
                </Reveal>

                <div ref={ref} className="mt-14">
                    {/* estações */}
                    <div className="relative">
                        <div className="lp-route absolute left-[8%] right-[8%] top-6 hidden h-[2px] md:block" style={{ backgroundImage: 'linear-gradient(90deg, rgba(5,150,105,.35) 50%, transparent 50%)' }} aria-hidden />
                        <div className="absolute left-[8%] top-6 hidden h-[2px] bg-[var(--lp-emerald-deep)] transition-all duration-[1200ms] ease-out md:block" style={{ width: `${(step / (STATIONS.length - 1)) * 84}%` }} aria-hidden />
                        <ol className="relative grid grid-cols-3 gap-y-6 md:grid-cols-6">
                            {STATIONS.map((s, i) => {
                                const done = i < step
                                const on = i === step
                                return (
                                    <li key={s.label} className="flex flex-col items-center">
                                        <button
                                            type="button"
                                            onClick={() => setStep(i)}
                                            aria-current={on ? 'step' : undefined}
                                            aria-label={`${i + 1}. ${s.label}`}
                                            className={`flex h-12 w-12 items-center justify-center rounded-full border-2 transition-all duration-700 ${on ? 'lp-pulse scale-110 border-[var(--lp-emerald-deep)] bg-[var(--lp-emerald-deep)] text-white' : done ? 'border-[var(--lp-emerald-deep)] bg-white text-[var(--lp-emerald-deep)]' : 'border-black/10 bg-white text-black/35 hover:text-black/60'}`}
                                        >
                                            <s.icon className="h-5 w-5" />
                                        </button>
                                        <span className={`mt-2.5 text-sm font-semibold transition-colors ${on ? 'text-[var(--lp-text)]' : 'text-black/40'}`}>{s.label}</span>
                                    </li>
                                )
                            })}
                        </ol>
                    </div>

                    {/* palco */}
                    <div className="mt-12 grid items-center gap-10 rounded-[32px] border border-black/[0.06] bg-[var(--lp-paper-2)] p-6 sm:p-10 lg:grid-cols-2">
                        <div key={`t-${step}`} className="lp-msg text-left">
                            <p className="lp-mono text-xs font-semibold text-[var(--lp-emerald-deep)]">PASSO {step + 1} DE {STATIONS.length}</p>
                            <h3 className="lp-display mt-3 text-3xl font-bold leading-tight sm:text-4xl">{active.title}</h3>
                            <p className="mt-4 text-lg leading-relaxed text-[var(--lp-text-soft)]">{active.text}</p>
                            <div className="mt-6 h-1 w-full max-w-sm overflow-hidden rounded-full bg-black/[0.07]" aria-hidden>
                                {!reduced && inView && <div key={`p-${step}`} className="lp-progress h-full rounded-full bg-[var(--lp-emerald-deep)]" style={{ animationDuration: `${STEP_MS}ms` }} />}
                            </div>
                        </div>
                        <div key={`s-${step}`} className="mx-auto flex min-h-[300px] w-full max-w-md flex-col justify-center">
                            <Stage index={step} />
                        </div>
                    </div>
                    <p className="mt-4 text-center text-sm text-[var(--lp-text-soft)]">
                        A cliente sumiu no meio da conversa? O <strong>follow-up automático</strong> chama de volta dentro da janela de 24 horas.
                    </p>
                </div>
            </div>
        </section>
    )
}
