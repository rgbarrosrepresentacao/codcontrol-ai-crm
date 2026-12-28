'use client'
import Link from 'next/link'
import Image from 'next/image'
import {
    ArrowRight, Bot, Check, CheckCircle2, Code2, Megaphone, MessageCircle, Mic, Smartphone, BellRing, BookOpen,
    Workflow, Truck, TrendingUp, Clock, Sparkles, Users, MapPin, ShieldCheck, Plus, Info, QrCode,
} from 'lucide-react'
import { COMPLETE_PLAN, SOURCE_CODE_OFFER, AI_CREDIT_PACKS, AI_TRIAL_BONUS_REAIS } from '@/lib/offers'

const MENOR_RECARGA = Math.min(...AI_CREDIT_PACKS.map(p => p.reais))
import { Reveal } from './motion'

const SIGNUP = '/register?plan=completo'
const SUPPORT_WHATSAPP = 'https://wa.me/5598984426359'

/* ─── Faixa de funções ───────────────────────────────────────────────────── */

const FEATURES_STRIP = [
    'Vendedora IA 24h', 'Orçamentos e serviços', 'Responde por áudio', 'Entende áudio e foto', 'CRM Kanban', 'Chat ao vivo', 'API Oficial da Meta',
    'Conexão por QR Code', 'Follow-up automático', 'Avisos de entrega', 'Integração com a Logzz', 'Confere o CEP',
    'Lucro por anúncio', 'Aviso de venda para a Meta', 'Funis com áudio', 'Base de Conhecimento', 'Fichas de produto',
    'Campanhas por anúncio', 'Alerta de venda no WhatsApp', 'App para Android', 'Conecta com o Claude',
]

export function FeatureStrip() {
    const row = [...FEATURES_STRIP, ...FEATURES_STRIP]
    return (
        <div className="lp-marquee-wrap relative overflow-hidden border-y border-black/[0.06] bg-white py-5" aria-label="Funções incluídas no plano">
            <div className="lp-marquee flex w-max gap-3">
                {row.map((t, i) => (
                    <span key={i} className="inline-flex items-center gap-2 whitespace-nowrap rounded-full bg-[var(--lp-paper)] px-4 py-2 text-sm font-semibold text-[var(--lp-text)]" aria-hidden={i >= FEATURES_STRIP.length}>
                        <span className="h-1.5 w-1.5 rounded-full bg-[var(--lp-emerald)]" />{t}
                    </span>
                ))}
            </div>
            <div className="pointer-events-none absolute inset-y-0 left-0 w-16 bg-gradient-to-r from-white to-transparent" />
            <div className="pointer-events-none absolute inset-y-0 right-0 w-16 bg-gradient-to-l from-white to-transparent" />
        </div>
    )
}

/* ─── Grade de recursos ──────────────────────────────────────────────────── */

function Tile({ className = '', children }: { className?: string; children: React.ReactNode }) {
    return <div className={`group relative overflow-hidden rounded-[28px] border border-black/[0.07] bg-white p-6 text-left transition-shadow duration-500 hover:shadow-[0_24px_60px_-30px_rgba(5,150,105,0.45)] ${className}`}>{children}</div>
}
function TileHead({ icon: I, title, text, dark = false }: { icon: typeof Bot; title: string; text: string; dark?: boolean }) {
    return (
        <>
            <span className={`flex h-11 w-11 items-center justify-center rounded-2xl ${dark ? 'bg-white/10 text-[var(--lp-mint)]' : 'bg-emerald-50 text-[var(--lp-emerald-deep)]'}`}><I className="h-5 w-5" /></span>
            <h3 className={`lp-display mt-5 text-xl font-bold ${dark ? 'text-white' : ''}`}>{title}</h3>
            <p className={`mt-2 text-[15px] leading-relaxed ${dark ? 'text-[var(--lp-on-dark-soft)]' : 'text-[var(--lp-text-soft)]'}`}>{text}</p>
        </>
    )
}

export function FeatureBento() {
    return (
        <section id="recursos" className="scroll-mt-20 bg-[var(--lp-paper)] py-24 sm:py-32">
            <div className="mx-auto max-w-7xl px-4 sm:px-6">
                <Reveal className="max-w-3xl text-left">
                    <p className="text-sm font-bold uppercase tracking-[0.18em] text-[var(--lp-emerald-deep)]">Tudo incluso</p>
                    <h2 className="lp-display mt-3 text-4xl font-extrabold leading-[1.02] sm:text-6xl">Um sistema inteiro. Sem pagar a mais por nada.</h2>
                    <p className="mt-5 text-lg text-[var(--lp-text-soft)]">O que costuma ficar espalhado em várias ferramentas, aqui vem junto, no mesmo plano.</p>
                </Reveal>

                <div className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <Reveal className="sm:col-span-2 lg:row-span-2">
                        <Tile className="lp-dark h-full !border-transparent">
                            <TileHead dark icon={Bot} title="Camila, a vendedora que não dorme" text="Atende várias clientes ao mesmo tempo, responde por texto ou áudio, entende o áudio e a foto que a cliente manda e vende do jeito que você ensinar." />
                            <div className="mt-8 space-y-2.5">
                                <p className="ml-auto w-fit max-w-[80%] rounded-2xl rounded-br-md bg-[#1f5f49] px-4 py-2.5 text-sm text-white">Tem na cor preta? Quanto fica o frete?</p>
                                <p className="w-fit max-w-[85%] rounded-2xl rounded-bl-md bg-white/[0.07] px-4 py-2.5 text-sm text-[#e5efe9]">Tem sim! E o frete é grátis: você paga só os R$ 197 quando receber 😊</p>
                                <div className="flex w-fit items-center gap-2 rounded-2xl rounded-bl-md bg-white/[0.07] px-4 py-2.5 text-[var(--lp-mint)]">
                                    <Mic className="h-4 w-4" />
                                    <span className="lp-wave flex h-5 items-center gap-[3px]" aria-hidden>{[8, 14, 10, 18, 7, 15, 11, 17, 9, 13, 6, 12].map((h, k) => <i key={k} style={{ height: h, animationDelay: `${k * 85}ms` }} />)}</span>
                                    <span className="text-xs text-white/60">resposta em áudio</span>
                                </div>
                            </div>
                            <ul className="mt-8 flex flex-wrap gap-2">
                                {['Texto', 'Áudio', 'Foto', 'Várias conversas ao mesmo tempo', 'Dia e madrugada'].map(t => (
                                    <li key={t} className="rounded-full border border-[var(--lp-line-strong)] px-3 py-1.5 text-xs font-semibold text-white/80">{t}</li>
                                ))}
                            </ul>
                        </Tile>
                    </Reveal>
                    <Reveal className="sm:col-span-2" delay={80}>
                        <Tile className="h-full">
                            <TileHead icon={Users} title="Chat ao vivo + CRM" text="Todas as conversas num lugar só e um quadro com cada cliente na etapa certa. Quer assumir? Pause a IA naquela conversa." />
                            <div className="mt-6 grid grid-cols-3 gap-2" aria-hidden>
                                {[['Novo', 3], ['Negociando', 2], ['Pedido feito', 4]].map(([n, c]) => (
                                    <div key={n as string} className="rounded-xl bg-[var(--lp-paper)] p-2">
                                        <p className="text-[11px] font-semibold text-black/50">{n}</p>
                                        {Array.from({ length: c as number }).map((_, k) => <div key={k} className="mt-1.5 h-3 rounded bg-white" />)}
                                    </div>
                                ))}
                            </div>
                        </Tile>
                    </Reveal>
                    <Reveal delay={120}><Tile className="h-full"><TileHead icon={QrCode} title="WhatsApp do seu jeito" text="API Oficial da Meta ou conexão por QR Code. Até 3 números na mesma conta." /></Tile></Reveal>
                    <Reveal delay={160}><Tile className="h-full"><TileHead icon={Clock} title="Follow-up automático" text="Cliente sumiu? A Camila chama de volta no tempo certo, antes de fechar as 24 horas da conversa." /></Tile></Reveal>

                    <Reveal className="sm:col-span-2">
                        <Tile className="h-full">
                            <TileHead icon={Truck} title="Avisos de entrega" text="Entrega agendada, dia da entrega e remarcação, tudo no automático com a Logzz. A cliente fica sabendo sem você precisar digitar." />
                            <div className="mt-6 flex flex-wrap gap-2">
                                {['📅 Agendado para sexta', '🚚 Hoje é o dia', '🔁 Vamos remarcar?'].map(t => <span key={t} className="rounded-full bg-[var(--lp-paper)] px-3 py-1.5 text-sm font-medium">{t}</span>)}
                            </div>
                        </Tile>
                    </Reveal>
                    <Reveal className="sm:col-span-2" delay={80}>
                        <Tile className="h-full">
                            <TileHead icon={TrendingUp} title="Lucro por anúncio" text="Quanto cada anúncio gastou, quantas compraram e quanto sobrou, já descontando os custos da entrega. E a Meta recebe o aviso de cada venda." />
                            <div className="mt-6 flex h-16 items-end gap-2" aria-hidden>
                                {[40, 62, 35, 80, 55, 92, 70].map((h, k) => <div key={k} className="flex-1 rounded-t-md bg-gradient-to-t from-emerald-500 to-emerald-300" style={{ height: `${h}%` }} />)}
                            </div>
                        </Tile>
                    </Reveal>

                    <Reveal><Tile className="h-full"><TileHead icon={BookOpen} title="Base de Conhecimento" text="Ensine uma vez: preço, tamanhos, garantia, cidades de entrega. A Camila usa em toda conversa." /></Tile></Reveal>
                    <Reveal delay={80}><Tile className="h-full"><TileHead icon={Workflow} title="Funis com áudio" text="Sequências de mensagens, áudios e fotos que esperam a cliente responder antes de seguir." /></Tile></Reveal>
                    <Reveal delay={120}><Tile className="h-full"><TileHead icon={Megaphone} title="Campanhas por anúncio" text="Um roteiro de venda para cada anúncio. A Camila reconhece de qual anúncio a cliente veio." /></Tile></Reveal>
                    <Reveal delay={160}><Tile className="h-full"><TileHead icon={Smartphone} title="App no celular" text="Aviso a cada mensagem nova e a cada venda, sem precisar abrir o site. Para Android." /></Tile></Reveal>

                    <Reveal className="sm:col-span-2">
                        <a href="#claude" className="block h-full">
                            <Tile className="h-full !border-[var(--lp-gold)]/40 bg-gradient-to-br from-[#fff7e6] to-white">
                                <TileHead icon={Sparkles} title="Conecta com o Claude" text="Peça relatórios e tarefas em português, pelo site ou pelo app do Claude: “como foram as vendas hoje?”" />
                                <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-bold text-amber-700">Ver como funciona <ArrowRight className="h-4 w-4" /></span>
                            </Tile>
                        </a>
                    </Reveal>
                    <Reveal delay={80}><Tile className="h-full"><TileHead icon={BellRing} title="Alerta de venda" text="Cada venda nova chega no seu WhatsApp com todos os dados do pedido." /></Tile></Reveal>
                    <Reveal delay={120}><Tile className="h-full"><TileHead icon={MapPin} title="Área de entrega" text="Diga em quais cidades a Logzz entrega cada produto. A Camila confere o CEP antes de fechar o pedido." /></Tile></Reveal>
                </div>
            </div>
        </section>
    )
}

/* ─── Muita coisa por pouco ──────────────────────────────────────────────── */

const INCLUDED = [
    'Vendedora IA 24 horas', 'Respostas em áudio', 'Leitura de áudio e foto', 'Chat ao vivo', 'CRM Kanban', 'API Oficial da Meta',
    'Conexão por QR Code', 'Até 3 números', 'Follow-up automático', 'Avisos de entrega', 'Integração com a Logzz', 'Conferência de CEP',
    'Lucro por anúncio', 'Aviso de venda para a Meta', 'Funis com áudio', 'Base de Conhecimento', 'Campanhas por anúncio', 'Alerta de venda',
    'App para Android', 'Conector do Claude',
]

export function ValueStack() {
    return (
        <section className="bg-[var(--lp-paper)] pb-24 sm:pb-32">
            <div className="mx-auto max-w-7xl px-4 sm:px-6">
                <Reveal>
                    <div className="lp-dark relative overflow-hidden rounded-[36px] p-7 sm:p-12">
                        <div className="lp-glow right-[-10%] top-[-30%] h-[380px] w-[380px] bg-[var(--lp-gold)]/15" />
                        <div className="relative grid gap-12 lg:grid-cols-[0.9fr_1.1fr]">
                            <div className="text-left">
                                <p className="text-sm font-bold uppercase tracking-[0.18em] text-[var(--lp-gold)]">Muita coisa. Pouco dinheiro.</p>
                                <p className="lp-display mt-5 text-6xl font-extrabold leading-none text-white sm:text-7xl">{COMPLETE_PLAN.price}</p>
                                <p className="mt-2 text-lg text-[var(--lp-on-dark-soft)]">por mês, com tudo liberado</p>
                                <p className="lp-display mt-8 text-3xl font-bold leading-tight text-white sm:text-4xl">
                                    Menos de <span className="text-[var(--lp-gold)]">R$ 2 por dia</span> para ter uma vendedora atendendo de dia e de madrugada.
                                </p>
                                <p className="mt-5 text-[15px] leading-relaxed text-[var(--lp-on-dark-soft)]">
                                    Uma pessoa para cobrir esse horário custaria mais de um salário por mês. Aqui, {INCLUDED.length} funções vêm juntas num plano só.
                                </p>
                                <p className="mt-6 flex items-start gap-2 rounded-2xl border border-[var(--lp-line)] bg-white/[0.04] p-4 text-sm leading-relaxed text-[var(--lp-on-dark-soft)]">
                                    <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--lp-mint)]" />
                                    A IA gasta créditos conforme conversa. No teste você ganha R$ {AI_TRIAL_BONUS_REAIS} de presente; depois recarrega dentro do CodControl, a partir de R$ {MENOR_RECARGA}, e paga só pelo que usar. Se preferir, use a sua própria chave da OpenAI.
                                </p>
                            </div>
                            <ul className="grid content-start gap-x-6 gap-y-3 sm:grid-cols-2">
                                {INCLUDED.map(t => (
                                    <li key={t} className="flex items-center justify-between gap-3 border-b border-[var(--lp-line)] pb-3 text-left">
                                        <span className="flex items-center gap-2.5 text-[15px] text-white"><Check className="h-4 w-4 shrink-0 text-[var(--lp-mint)]" />{t}</span>
                                        <span className="shrink-0 rounded-full bg-[var(--lp-mint)]/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[var(--lp-mint)]">incluso</span>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    </div>
                </Reveal>
            </div>
        </section>
    )
}

/* ─── Preço ──────────────────────────────────────────────────────────────── */

export function Pricing() {
    return (
        <section id="planos" className="scroll-mt-20 bg-white py-24 sm:py-32">
            <div className="mx-auto max-w-6xl px-4 sm:px-6">
                <Reveal className="mx-auto max-w-2xl text-center">
                    <p className="text-sm font-bold uppercase tracking-[0.18em] text-[var(--lp-emerald-deep)]">Preço</p>
                    <h2 className="lp-display mt-3 text-4xl font-extrabold leading-[1.02] sm:text-6xl">Um plano. Tudo liberado.</h2>
                    <p className="mt-5 text-lg text-[var(--lp-text-soft)]">Teste {COMPLETE_PLAN.trialDays} dias grátis, sem cartão. Gostou? Assine e continue de onde parou.</p>
                </Reveal>

                <div className="mt-14 grid items-stretch gap-6 lg:grid-cols-[1.15fr_1fr]">
                    <Reveal>
                        <div className="lp-dark relative flex h-full flex-col overflow-hidden rounded-[32px] p-8 text-left sm:p-10">
                            <div className="lp-glow right-[-20%] top-[-30%] h-[320px] w-[320px] bg-[var(--lp-emerald)]/30" />
                            <span className="relative w-fit rounded-full bg-[var(--lp-emerald)] px-3 py-1 text-[11px] font-black uppercase tracking-[0.2em] text-[var(--lp-ink)]">Tudo liberado</span>
                            <h3 className="lp-display relative mt-6 text-3xl font-bold text-white">{COMPLETE_PLAN.name}</h3>
                            <div className="relative mt-3 flex flex-wrap items-baseline gap-x-2">
                                <span className="lp-display whitespace-nowrap text-6xl font-extrabold text-white">{COMPLETE_PLAN.price}</span>
                                <span className="text-sm font-semibold uppercase tracking-widest text-[var(--lp-on-dark-soft)]">{COMPLETE_PLAN.period}</span>
                            </div>
                            <p className="relative mt-2 text-sm text-[var(--lp-on-dark-soft)]">{COMPLETE_PLAN.trialDays} dias grátis para testar. Cancele quando quiser.</p>
                            <ul className="relative mt-8 flex-1 space-y-3.5">
                                {COMPLETE_PLAN.features.map(f => (
                                    <li key={f} className="flex items-center gap-3 text-[15px] text-white"><CheckCircle2 className="h-5 w-5 shrink-0 text-[var(--lp-mint)]" />{f}</li>
                                ))}
                            </ul>
                            <Link href={SIGNUP} className="group relative mt-10 inline-flex items-center justify-center gap-2 rounded-2xl bg-[var(--lp-emerald)] px-6 py-4 text-lg font-bold text-[var(--lp-ink)] transition-transform hover:scale-[1.02] active:scale-95">
                                Começar meus 7 dias grátis <ArrowRight className="h-5 w-5 transition-transform group-hover:translate-x-1" />
                            </Link>
                            <p className="relative mt-3 text-center text-xs text-[var(--lp-on-dark-soft)]">Sem cartão no teste · pagamento seguro pela Kiwify</p>
                        </div>
                    </Reveal>

                    <Reveal delay={120}>
                        <div className="flex h-full flex-col rounded-[32px] border border-black/[0.08] bg-[var(--lp-paper)] p-8 text-left sm:p-10">
                            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white text-[var(--lp-emerald-deep)]"><Code2 className="h-5 w-5" /></span>
                            <h3 className="lp-display mt-6 text-3xl font-bold">{SOURCE_CODE_OFFER.name}</h3>
                            <div className="mt-3 flex flex-wrap items-baseline gap-x-2">
                                <span className="lp-display whitespace-nowrap text-5xl font-extrabold">{SOURCE_CODE_OFFER.price}</span>
                                <span className="text-sm font-semibold uppercase tracking-widest text-[var(--lp-text-soft)]">{SOURCE_CODE_OFFER.period}</span>
                            </div>
                            <p className="mt-2 text-sm text-[var(--lp-text-soft)]">Para quem quer ter o próprio CodControl, no seu servidor e com a sua marca.</p>
                            <ul className="mt-7 space-y-3">
                                {SOURCE_CODE_OFFER.includes.map(f => (
                                    <li key={f} className="flex items-start gap-3 text-[15px]"><CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[var(--lp-emerald-deep)]" />{f}</li>
                                ))}
                            </ul>
                            <div className="mt-6 flex-1 space-y-2 text-sm text-[var(--lp-text-soft)]">
                                <p><strong className="text-[var(--lp-text)]">Licença:</strong> {SOURCE_CODE_OFFER.license}</p>
                                <p>{SOURCE_CODE_OFFER.notIncluded}</p>
                            </div>
                            <a href={SOURCE_CODE_OFFER.contactUrl} target="_blank" rel="noopener noreferrer" className="mt-8 inline-flex items-center justify-center gap-2 rounded-2xl border-2 border-[var(--lp-text)] px-6 py-4 text-base font-bold transition-colors hover:bg-white">
                                <MessageCircle className="h-5 w-5" /> Falar no WhatsApp
                            </a>
                        </div>
                    </Reveal>
                </div>
            </div>
        </section>
    )
}

/* ─── Quem fez ───────────────────────────────────────────────────────────── */

export function Founder() {
    return (
        <section className="bg-white pb-24 sm:pb-32">
            <div className="mx-auto max-w-4xl px-4 sm:px-6">
                <Reveal>
                    <figure className="relative rounded-[32px] border border-black/[0.07] bg-[var(--lp-paper)] p-8 text-left sm:p-12">
                        <div className="lp-route-v absolute bottom-10 left-8 top-10 hidden w-[2px] sm:block" aria-hidden />
                        <blockquote className="lp-display text-2xl font-semibold leading-snug sm:pl-8 sm:text-3xl">
                            “O CodControl nasceu dentro da nossa própria operação de vendas com pagamento na entrega. Cada função que está aqui existe porque a gente precisou dela para vender mais e perder menos pedido.”
                        </blockquote>
                        <figcaption className="mt-8 flex items-center gap-3 sm:pl-8">
                            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--lp-emerald-deep)] text-sm font-black text-white">R</span>
                            <span><span className="block font-bold">Rafael Akilys</span><span className="text-sm text-[var(--lp-text-soft)]">Fundador do CodControl</span></span>
                        </figcaption>
                    </figure>
                </Reveal>
            </div>
        </section>
    )
}

/* ─── Dúvidas ────────────────────────────────────────────────────────────── */

const FAQ = [
    { q: 'Preciso de cartão para testar?', a: 'Não. Você cria a conta, recebe um código no WhatsApp e usa tudo por 7 dias. Só paga se quiser continuar.' },
    { q: 'Funciona com o meu número de WhatsApp?', a: 'Sim. Você pode conectar pela API Oficial da Meta ou pelo QR Code, e ter até 3 números na mesma conta.' },
    { q: 'Como pago a inteligência artificial?', a: `A Camila gasta créditos de IA conforme conversa com as clientes. No teste você ganha R$ ${AI_TRIAL_BONUS_REAIS} de presente. Depois é só recarregar dentro do CodControl, a partir de R$ ${MENOR_RECARGA}, sem configurar nada, e você vê o saldo e quanto já gastou. Se preferir, pode colar a sua própria chave da OpenAI e pagar direto a eles.` },
    { q: 'A Meta cobra alguma coisa?', a: 'Na API Oficial, cada número tem 1.000 respostas grátis por mês, para clientes que falaram com você nas últimas 24 horas. Passando disso, ou para mandar mensagem depois das 24 horas, a Meta cobra por mensagem, direto de você. Conversas que começam por anúncio de clique para o WhatsApp têm um período sem cobrança. Pelo QR Code não tem cobrança da Meta.' },
    { q: 'Como funciona a conexão com o Claude?', a: 'Você cria um link em “Conectar Claude” e cola no Claude, em Configurações → Conectores. Aí é só pedir em português. Você escolhe se ele só vê, se também edita ou se tem acesso total. É preciso ter uma conta no Claude.' },
    { q: 'Serve para o meu negócio?', a: 'Serve para quem atende pelo WhatsApp: loja, gráfica, clínica, salão, prestador de serviço, produto digital e venda com pagamento na entrega. Em cada produto ou serviço você escolhe como a IA trabalha: fecha o pedido na entrega, manda o link de pagamento ou tira as dúvidas e junta o que você precisa para passar o orçamento.' },
    { q: 'Funciona com a Logzz?', a: 'Sim. Com a Logzz conectada, o status de cada pedido se atualiza sozinho e a cliente recebe os avisos de entrega automaticamente.' },
    { q: 'Posso cancelar quando quiser?', a: 'Pode. A assinatura é mensal, pela Kiwify, sem fidelidade.' },
    { q: 'O que é o sistema completo de R$ 1.500?', a: 'É para quem quer ter o próprio CodControl: você recebe o código, a gente instala no seu servidor e você tem 30 dias de suporte. Pode usar e cobrar dos seus clientes, mas não pode revender o código.' },
]

export function Faq() {
    return (
        <section id="faq" className="scroll-mt-20 bg-[var(--lp-paper)] py-24 sm:py-32">
            <div className="mx-auto grid max-w-6xl gap-12 px-4 sm:px-6 lg:grid-cols-[0.8fr_1.2fr]">
                <Reveal className="text-left">
                    <p className="text-sm font-bold uppercase tracking-[0.18em] text-[var(--lp-emerald-deep)]">Dúvidas</p>
                    <h2 className="lp-display mt-3 text-4xl font-extrabold leading-[1.02] sm:text-5xl">Perguntas que todo mundo faz.</h2>
                    <p className="mt-5 text-[var(--lp-text-soft)]">Não achou a sua? Fale com a gente no WhatsApp.</p>
                    <a href={SUPPORT_WHATSAPP} target="_blank" rel="noopener noreferrer" className="mt-6 inline-flex items-center gap-2 rounded-full bg-white px-5 py-3 text-sm font-bold shadow-sm transition-transform hover:scale-[1.02]">
                        <MessageCircle className="h-4 w-4 text-[var(--lp-emerald-deep)]" /> Falar com o suporte
                    </a>
                </Reveal>
                <div className="space-y-3">
                    {FAQ.map((f, i) => (
                        <Reveal key={f.q} delay={i * 40}>
                            <details className="group rounded-2xl border border-black/[0.07] bg-white px-5 py-4 text-left open:shadow-sm">
                                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold [&::-webkit-details-marker]:hidden">
                                    {f.q}
                                    <Plus className="h-5 w-5 shrink-0 text-[var(--lp-emerald-deep)] transition-transform duration-300 group-open:rotate-45" />
                                </summary>
                                <p className="mt-3 leading-relaxed text-[var(--lp-text-soft)]">{f.a}</p>
                            </details>
                        </Reveal>
                    ))}
                </div>
            </div>
        </section>
    )
}

/* ─── Chamada final + rodapé ─────────────────────────────────────────────── */

export function FinalCta() {
    return (
        <section className="lp-dark relative overflow-hidden py-24 sm:py-32">
            <div className="lp-glow left-1/2 top-1/2 h-[520px] w-[520px] -translate-x-1/2 -translate-y-1/2 bg-[var(--lp-emerald)]/20" />
            <Reveal className="relative mx-auto max-w-4xl px-4 text-center sm:px-6">
                <p className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--lp-mint)]"><ShieldCheck className="h-4 w-4" /> 7 dias grátis · sem cartão</p>
                <h2 className="lp-display mt-5 text-4xl font-extrabold leading-[1.02] text-white sm:text-7xl">A próxima venda pode chegar às 2 da manhã.</h2>
                <p className="mx-auto mt-6 max-w-xl text-lg text-[var(--lp-on-dark-soft)]">Deixe a Camila pronta para atender. Você acorda com o pedido feito.</p>
                <Link href={SIGNUP} className="group mt-10 inline-flex items-center gap-2 rounded-2xl bg-[var(--lp-emerald)] px-8 py-5 text-lg font-bold text-[var(--lp-ink)] shadow-[0_18px_60px_-12px_rgba(16,185,129,0.8)] transition-transform hover:scale-[1.03] active:scale-95">
                    Começar agora, é grátis <ArrowRight className="h-5 w-5 transition-transform group-hover:translate-x-1" />
                </Link>
            </Reveal>
        </section>
    )
}

export function LandingFooter() {
    return (
        <footer className="border-t border-[var(--lp-line)] bg-[var(--lp-ink)] py-12 text-[var(--lp-on-dark-soft)]">
            <div className="mx-auto flex max-w-7xl flex-col gap-8 px-4 sm:px-6 md:flex-row md:items-start md:justify-between">
                <div className="max-w-sm text-left">
                    <Link href="/" className="flex items-center gap-2.5">
                        <Image src="/logo.png" alt="" width={30} height={30} className="rounded-lg" />
                        <span className="lp-display text-lg font-bold text-white">CodControl <span className="text-[var(--lp-mint)]">AI</span></span>
                    </Link>
                    <p className="mt-4 text-sm leading-relaxed">Atendimento com IA no WhatsApp para qualquer negócio: vendas, orçamentos, pedidos e lucro num lugar só.</p>
                </div>
                <nav className="grid grid-cols-2 gap-x-12 gap-y-3 text-left text-sm sm:grid-cols-3">
                    <a href="#demo" className="hover:text-white">Como funciona</a>
                    <a href="#claude" className="hover:text-white">Claude</a>
                    <a href="#planos" className="hover:text-white">Preço</a>
                    <a href="#faq" className="hover:text-white">Dúvidas</a>
                    <Link href="/termos-de-uso" className="hover:text-white">Termos de uso</Link>
                    <Link href="/politica-de-privacidade" className="hover:text-white">Privacidade</Link>
                    <Link href="/login" className="hover:text-white">Entrar</Link>
                    <Link href="/afiliados" className="hover:text-white">Seja afiliado</Link>
                    <a href={SUPPORT_WHATSAPP} target="_blank" rel="noopener noreferrer" className="hover:text-white">Suporte</a>
                </nav>
            </div>
            <div className="mx-auto mt-10 max-w-7xl border-t border-[var(--lp-line)] px-4 pt-6 text-left text-xs leading-relaxed sm:px-6">
                <p>© {new Date().getFullYear()} CodControl AI. Todos os direitos reservados.</p>
                <p className="mt-2 opacity-80">Claude é uma marca da Anthropic. WhatsApp é uma marca da Meta. Logzz é uma marca de seus donos. O CodControl não tem vínculo com essas empresas.</p>
            </div>
        </footer>
    )
}

export function FloatingWhatsApp() {
    return (
        <a
            href={SUPPORT_WHATSAPP}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Fale conosco no WhatsApp"
            className="fixed bottom-5 right-5 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-[#25d366] text-white shadow-[0_12px_30px_-6px_rgba(37,211,102,0.6)] transition-transform hover:scale-110"
        >
            <MessageCircle className="h-7 w-7" />
        </a>
    )
}
