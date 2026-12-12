'use client'
import { useState } from 'react'
import { Check, Eye, Pencil, ShieldCheck, Sparkles, Pause, Play, Wrench, Link2, Plug, MessageSquareText, Smartphone } from 'lucide-react'
import { Reveal, useInView, useReducedMotion, useTimeline, useTyping } from './motion'

type Scene = { ask: string; tool: string; answer: string[] }

const SCENES: Scene[] = [
    {
        ask: 'Como foram as vendas hoje?',
        tool: 'ver_resumo',
        answer: ['Hoje até agora: 18 conversas, 7 pedidos e R$ 1.379,00 em vendas.', '3 clientes estão esperando resposta. Quer que eu mostre quem são?'],
    },
    {
        ask: 'Quem está esperando eu responder?',
        tool: 'listar_conversas',
        answer: ['• Maria, há 12 min: perguntou do tamanho', '• João, há 25 min: quer remarcar a entrega', '• Carla, há 40 min: mandou um áudio'],
    },
    {
        ask: 'Pausa a IA na conversa do João, que eu mesmo respondo.',
        tool: 'pausar_ia_conversa',
        answer: ['Feito! A Camila parou na conversa do João.', 'O atendimento dele agora é seu.'],
    },
    {
        ask: 'Cria a ficha do produto novo: Cinta Modeladora, R$ 147, pagamento na entrega.',
        tool: 'salvar_produto',
        answer: ['Pronto! A Cinta Modeladora está cadastrada.', 'A Camila já pode vender esse produto.'],
    },
]

// Cada cena tem 4 fases: digitar a pergunta → ferramenta rodando → concluída → resposta.
const ASK_MS = 48
const ANSWER_MS = 26
const DURATIONS = SCENES.flatMap(s => [
    900 + s.ask.length * ASK_MS,
    2000,
    800,
    s.answer.join(' ').length * ANSWER_MS + 3600,
])

function ClaudeWindow() {
    const reduced = useReducedMotion()
    const { ref, inView } = useInView<HTMLDivElement>(0.3)
    const [paused, setPaused] = useState(false)
    const [step, setStep] = useTimeline(DURATIONS, inView && !paused, reduced)
    const sceneIdx = Math.floor(step / 4)
    const phase = step % 4
    const scene = SCENES[sceneIdx]
    const answerText = scene.answer.join('\n')
    const ask = useTyping(scene.ask, phase === 0, ASK_MS, reduced)
    const ans = useTyping(answerText, phase === 3, ANSWER_MS, reduced)
    const askShown = phase === 0 ? ask.shown : scene.ask
    const answerShown = phase === 3 ? ans.shown : ''

    return (
        <div ref={ref} className="relative">
            <div className="lp-glow -inset-6 bg-[var(--lp-gold)]/10" aria-hidden />
            <div className="relative overflow-hidden rounded-[26px] border border-[var(--lp-line-strong)] bg-[#0b1d17] shadow-[0_50px_140px_-40px_rgba(245,184,61,0.35)]">
                {/* barra do "vídeo" */}
                <div className="flex items-center justify-between border-b border-[var(--lp-line)] px-4 py-3">
                    <div className="flex items-center gap-2">
                        <span className="h-2.5 w-2.5 rounded-full bg-white/15" /><span className="h-2.5 w-2.5 rounded-full bg-white/15" /><span className="h-2.5 w-2.5 rounded-full bg-white/15" />
                        <span className="ml-3 inline-flex items-center gap-1.5 text-sm font-semibold text-white"><Sparkles className="h-4 w-4 text-[var(--lp-gold)]" /> Claude</span>
                    </div>
                    <span className="lp-mono rounded-full bg-[var(--lp-gold)]/15 px-2.5 py-1 text-[10px] font-semibold tracking-wider text-[var(--lp-gold)]">CÂMERA LENTA · 0,5×</span>
                </div>

                {/* conversa */}
                <div className="flex min-h-[360px] flex-col gap-4 p-5 sm:min-h-[380px] sm:p-6" aria-live="off">
                    <div className="flex justify-end">
                        <p className={`max-w-[85%] rounded-2xl rounded-br-md bg-white/[0.08] px-4 py-3 text-left text-[15px] text-white ${phase === 0 && !ask.done ? 'lp-caret' : ''}`}>{askShown}</p>
                    </div>

                    {phase >= 1 && (
                        <div className="lp-msg rounded-2xl border border-[var(--lp-line-strong)] bg-black/20 p-3.5 text-left">
                            <div className="flex items-center justify-between">
                                <span className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--lp-on-dark-soft)]"><Wrench className="h-3.5 w-3.5" /> Usando o conector CodControl</span>
                                {phase === 1
                                    ? <span className="lp-spin h-4 w-4 rounded-full border-2 border-[var(--lp-mint)] border-t-transparent" aria-hidden />
                                    : <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--lp-mint)]"><Check className="h-3.5 w-3.5" /> concluído</span>}
                            </div>
                            <p className="lp-mono mt-2 text-sm text-white">codcontrol · <span className="text-[var(--lp-gold)]">{scene.tool}</span></p>
                        </div>
                    )}

                    {phase >= 3 && (
                        <div className="flex gap-3 text-left">
                            <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--lp-gold)]/20 text-[var(--lp-gold)]"><Sparkles className="h-3.5 w-3.5" /></span>
                            <p className={`whitespace-pre-line text-[15px] leading-relaxed text-[#e6f1ec] ${!ans.done ? 'lp-caret' : ''}`}>{answerShown}</p>
                        </div>
                    )}
                </div>

                {/* controles */}
                <div className="flex items-center gap-3 border-t border-[var(--lp-line)] px-4 py-3">
                    <button
                        type="button"
                        onClick={() => setPaused(p => !p)}
                        className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20"
                        aria-label={paused ? 'Continuar a demonstração' : 'Pausar a demonstração'}
                    >
                        {paused ? <Play className="h-3.5 w-3.5 fill-current" /> : <Pause className="h-3.5 w-3.5 fill-current" />}
                    </button>
                    <div className="flex flex-1 gap-1.5">
                        {SCENES.map((_, i) => (
                            <button key={i} type="button" onClick={() => setStep(i * 4)} className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10" aria-label={`Ver exemplo ${i + 1}`}>
                                <span className={`block h-full rounded-full bg-[var(--lp-gold)] transition-all duration-700 ${i < sceneIdx ? 'w-full' : i === sceneIdx ? '' : 'w-0'}`} style={i === sceneIdx ? { width: `${((phase + 1) / 4) * 100}%` } : undefined} />
                            </button>
                        ))}
                    </div>
                    <span className="hidden text-[11px] text-[var(--lp-on-dark-soft)] sm:inline">Exemplo ilustrativo</span>
                </div>
            </div>
        </div>
    )
}

const LEVELS = [
    { icon: Eye, t: 'Só ver', d: 'Consulta vendas, conversas e pedidos. Não muda nada.' },
    { icon: Pencil, t: 'Ver e editar', d: 'Também cria produtos, campanhas, muda pedidos e pausa a IA.' },
    { icon: ShieldCheck, t: 'Acesso total', d: 'Também responde clientes, sempre te mostrando antes.' },
]

export function ClaudeSection() {
    return (
        <section id="claude" className="lp-dark relative scroll-mt-20 overflow-hidden py-24 sm:py-32">
            <div className="lp-glow right-[-10%] top-[10%] h-[460px] w-[460px] bg-[var(--lp-gold)]/10" />
            <div className="lp-glow bottom-[-15%] left-[-10%] h-[420px] w-[420px] bg-[var(--lp-emerald)]/15" />
            <div className="relative mx-auto grid max-w-7xl items-start gap-14 px-4 sm:px-6 lg:grid-cols-[1fr_1.1fr]">
                <Reveal className="text-left">
                    <p className="inline-flex items-center gap-2 rounded-full border border-[var(--lp-gold)]/30 bg-[var(--lp-gold)]/10 px-3.5 py-1.5 text-xs font-bold text-[var(--lp-gold)]">
                        <Sparkles className="h-3.5 w-3.5" /> Novo · Integração com o Claude
                    </p>
                    <h2 className="lp-display mt-6 text-4xl font-extrabold leading-[1.02] text-white sm:text-6xl">
                        Converse com o seu negócio. <span className="text-[var(--lp-gold)]">Em português.</span>
                    </h2>
                    <p className="mt-6 text-lg leading-relaxed text-[var(--lp-on-dark-soft)]">
                        Conecte o CodControl ao Claude, a inteligência artificial da Anthropic. Peça como se falasse com um gerente:
                        ele consulta suas vendas, conversas e pedidos — e faz as tarefas por você.
                    </p>

                    <ol className="mt-9 space-y-4">
                        {[
                            { icon: Link2, t: 'Crie o seu link', d: 'No CodControl, em “Conectar Claude”, com um clique.' },
                            { icon: Plug, t: 'Cole no Claude', d: 'Configurações → Conectores → Adicionar conector personalizado.' },
                            { icon: MessageSquareText, t: 'Pergunte o que quiser', d: 'No site ou no app do Claude no celular.' },
                        ].map((s, i) => (
                            <li key={s.t} className="flex items-start gap-4">
                                <span className="lp-mono flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--lp-line-strong)] text-sm font-semibold text-[var(--lp-mint)]">{i + 1}</span>
                                <div><p className="font-semibold text-white">{s.t}</p><p className="text-sm text-[var(--lp-on-dark-soft)]">{s.d}</p></div>
                            </li>
                        ))}
                    </ol>

                    <div className="mt-10 rounded-2xl border border-[var(--lp-line)] bg-white/[0.03] p-5">
                        <p className="text-sm font-semibold text-white">Você decide o que o Claude pode fazer</p>
                        <ul className="mt-4 grid gap-3 sm:grid-cols-3">
                            {LEVELS.map(l => (
                                <li key={l.t} className="rounded-xl bg-white/[0.04] p-3">
                                    <l.icon className="h-4 w-4 text-[var(--lp-mint)]" />
                                    <p className="mt-2 text-sm font-semibold text-white">{l.t}</p>
                                    <p className="mt-1 text-xs leading-relaxed text-[var(--lp-on-dark-soft)]">{l.d}</p>
                                </li>
                            ))}
                        </ul>
                    </div>
                </Reveal>

                <Reveal delay={150}>
                    <ClaudeWindow />
                    <div className="mt-6 flex flex-wrap gap-2">
                        {['Resumo do dia', 'Pedidos', 'Conversas', 'Fichas de produto', 'Campanhas', 'Follow-up', 'Lucro dos anúncios', 'Base de Conhecimento'].map(t => (
                            <span key={t} className="rounded-full border border-[var(--lp-line)] px-3 py-1.5 text-xs font-medium text-[var(--lp-on-dark-soft)]">{t}</span>
                        ))}
                        <span className="rounded-full bg-[var(--lp-mint)]/10 px-3 py-1.5 text-xs font-semibold text-[var(--lp-mint)]">+ de 20 ações</span>
                    </div>
                    <p className="mt-5 flex items-start gap-2 text-xs leading-relaxed text-[var(--lp-on-dark-soft)]/80">
                        <Smartphone className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        É preciso ter uma conta no Claude (claude.ai). Claude é uma marca da Anthropic; o CodControl não tem vínculo com a Anthropic.
                    </p>
                </Reveal>
            </div>
        </section>
    )
}
