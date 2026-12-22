'use client'
import { useMemo, useState, useSyncExternalStore } from 'react'
import {
    PlayCircle,
    BookOpen,
    Download,
    CheckCircle2,
    Circle,
    Clock,
    ExternalLink,
    GraduationCap,
    FileText,
    Search,
    ChevronRight,
    ChevronDown,
    Lock,
    Trophy,
    Sparkles,
} from 'lucide-react'
import { MODULOS, type Aula } from './aulas'

// Bônus: mini curso de estratégia (continua valendo).
const BONUS: Aula[] = [
    { n: 101, youtubeId: 'JdNC2E1ccdk', menu: 'Primeira Venda', title: 'Aula 1 — Boas-vindas + Mapa do jogo', duration: '08:12', summary: 'Boas-vindas ao mini curso de primeira venda e visão geral do caminho para começar com o pé direito.', steps: [] },
    { n: 102, youtubeId: 'UvXc7UZClGw', menu: 'Primeira Venda', title: 'Aula 2 — Escolhendo o produto certo', duration: '12:45', summary: 'Como escolher um produto com boa saída e fácil de vender.', steps: [] },
    { n: 103, youtubeId: 'LuAK8bbDN0c', menu: 'Primeira Venda', title: 'Aula 3 — Criativo que vende', duration: '15:20', summary: 'Como criar anúncios que chamam atenção e trazem conversa no WhatsApp.', steps: [] },
]

const TODOS_MODULOS = [
    ...MODULOS,
    { title: 'Mini curso Primeira Venda', subtitle: 'Bônus: dicas para vender o seu primeiro produto', lessons: BONUS },
]
const DISPONIVEIS = TODOS_MODULOS.flatMap(m => m.lessons).filter(a => a.youtubeId)
const TUTORIAIS = MODULOS.flatMap(m => m.lessons)
const CHAVE = 'cc_aulas_vistas'

const thumb = (id: string) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`

// Aulas assistidas ficam guardadas neste aparelho.
const EVENTO = 'cc-aulas-vistas'
const lerVistas = () => { try { return localStorage.getItem(CHAVE) || '[]' } catch { return '[]' } }
const assinar = (cb: () => void) => {
    window.addEventListener('storage', cb)
    window.addEventListener(EVENTO, cb)
    return () => { window.removeEventListener('storage', cb); window.removeEventListener(EVENTO, cb) }
}

type Material = { title: string; type: string; link: string }

export default function AcademyClient({ materials }: { materials: Material[] }) {
    const vistasTexto = useSyncExternalStore(assinar, lerVistas, () => '[]')
    const vistas = useMemo<number[]>(() => { try { return JSON.parse(vistasTexto) } catch { return [] } }, [vistasTexto])
    const [escolhida, setEscolhida] = useState<Aula | null>(null)
    // Sem aula escolhida, abre a próxima que falta assistir.
    const ativa = escolhida ?? DISPONIVEIS.find(a => !vistas.includes(a.n)) ?? DISPONIVEIS[0]
    const [busca, setBusca] = useState('')
    const [fechados, setFechados] = useState<string[]>([])

    const salvar = (lista: number[]) => {
        setEscolhida(ativa) // fica na aula de agora
        try { localStorage.setItem(CHAVE, JSON.stringify(lista)) } catch { }
        window.dispatchEvent(new Event(EVENTO))
    }
    const foiVista = (a: Aula) => vistas.includes(a.n)
    const alternarVista = (a: Aula) => salvar(foiVista(a) ? vistas.filter(n => n !== a.n) : [...vistas, a.n])

    const idx = DISPONIVEIS.findIndex(a => a.n === ativa.n)
    const proxima = idx >= 0 ? DISPONIVEIS[idx + 1] : undefined
    const irPara = (a: Aula) => {
        setEscolhida(a)
        if (typeof window !== 'undefined' && window.innerWidth < 1024) window.scrollTo({ top: 0, behavior: 'smooth' })
    }
    const concluirEIr = () => {
        if (!foiVista(ativa)) salvar([...vistas, ativa.n])
        if (proxima) irPara(proxima)
    }

    const tutoriaisNoAr = TUTORIAIS.filter(a => a.youtubeId)
    const feitos = tutoriaisNoAr.filter(foiVista).length
    const pct = tutoriaisNoAr.length ? Math.round((feitos / tutoriaisNoAr.length) * 100) : 0

    const termo = busca.trim().toLowerCase()
    const modulosFiltrados = useMemo(() => TODOS_MODULOS
        .map(m => ({ ...m, lessons: m.lessons.filter(a => !termo || `${a.title} ${a.menu}`.toLowerCase().includes(termo)) }))
        .filter(m => m.lessons.length > 0), [termo])

    const moduloDaAtiva = TODOS_MODULOS.find(m => m.lessons.some(a => a.n === ativa.n))

    return (
        <div className="p-4 md:p-8 space-y-6 max-w-7xl mx-auto">
            {/* Topo */}
            <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-emerald-600 via-emerald-500 to-teal-500 p-6 md:p-8 text-white shadow-lg">
                <div className="absolute -right-10 -top-10 h-48 w-48 rounded-full bg-white/10" />
                <div className="absolute right-20 -bottom-16 h-40 w-40 rounded-full bg-white/10" />
                <div className="relative flex flex-col md:flex-row md:items-end justify-between gap-6">
                    <div>
                        <div className="inline-flex items-center gap-2 rounded-full bg-white/20 px-3 py-1 text-xs font-semibold">
                            <GraduationCap className="w-4 h-4" /> Área de Membros
                        </div>
                        <h1 className="mt-3 text-2xl md:text-3xl font-bold">Aprenda a usar o CodControl, menu por menu</h1>
                        <p className="mt-1 text-emerald-50 text-sm md:text-base">Aulas curtas, de 1 a 3 minutos, no passo a passo. Assista na ordem ou vá direto no que precisa.</p>
                    </div>
                    <div className="w-full md:w-72 rounded-2xl bg-white/15 p-4 backdrop-blur">
                        <div className="flex items-center justify-between text-sm font-semibold">
                            <span className="flex items-center gap-2"><Trophy className="w-4 h-4" /> Seu progresso</span>
                            <span>{pct}%</span>
                        </div>
                        <div className="mt-2 h-2.5 rounded-full bg-white/25 overflow-hidden">
                            <div className="h-full rounded-full bg-white transition-all duration-500" style={{ width: `${pct}%` }} />
                        </div>
                        <p className="mt-2 text-xs text-emerald-50">{feitos} de {tutoriaisNoAr.length} aulas assistidas</p>
                    </div>
                </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Vídeo */}
                <div className="lg:col-span-2 space-y-5">
                    <div className="relative aspect-video rounded-2xl overflow-hidden border border-slate-200 shadow-xl bg-black">
                        <iframe
                            key={ativa.youtubeId || ''}
                            className="absolute inset-0 w-full h-full"
                            src={`https://www.youtube-nocookie.com/embed/${ativa.youtubeId}?rel=0&modestbranding=1`}
                            title={ativa.title}
                            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                            allowFullScreen
                        />
                    </div>

                    <div className="rounded-2xl border border-slate-200 bg-white p-5 md:p-6 shadow-sm">
                        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                            {moduloDaAtiva && <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-700">{moduloDaAtiva.title}</span>}
                            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-600">Menu {ativa.menu}</span>
                            <span className="flex items-center gap-1 text-slate-500"><Clock className="w-3.5 h-3.5" /> {ativa.duration}</span>
                        </div>
                        <h2 className="mt-3 text-xl md:text-2xl font-bold text-slate-900">{ativa.title}</h2>
                        <p className="mt-2 text-slate-600 leading-relaxed">{ativa.summary}</p>

                        {ativa.steps.length > 0 && (
                            <div className="mt-5">
                                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2"><Sparkles className="w-4 h-4 text-emerald-600" /> O que você vai aprender</h3>
                                <ol className="mt-3 space-y-2">
                                    {ativa.steps.map((s, i) => (
                                        <li key={i} className="flex gap-3 text-sm text-slate-700">
                                            <span className="flex-shrink-0 w-6 h-6 rounded-full bg-emerald-100 text-emerald-700 text-xs font-bold flex items-center justify-center">{i + 1}</span>
                                            <span className="pt-0.5">{s}</span>
                                        </li>
                                    ))}
                                </ol>
                            </div>
                        )}

                        <div className="mt-6 flex flex-col sm:flex-row gap-3">
                            <button
                                onClick={() => alternarVista(ativa)}
                                className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold border transition-colors ${foiVista(ativa) ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-white border-slate-200 text-slate-700 hover:border-emerald-300'}`}
                            >
                                {foiVista(ativa) ? <CheckCircle2 className="w-4 h-4" /> : <Circle className="w-4 h-4" />}
                                {foiVista(ativa) ? 'Aula assistida' : 'Marcar como assistida'}
                            </button>
                            {proxima && (
                                <button
                                    onClick={concluirEIr}
                                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 transition-colors"
                                >
                                    Próxima aula <ChevronRight className="w-4 h-4" />
                                </button>
                            )}
                            <a
                                href={`https://youtu.be/${ativa.youtubeId}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-500 hover:text-slate-800 sm:ml-auto"
                            >
                                Abrir no YouTube <ExternalLink className="w-4 h-4" />
                            </a>
                        </div>
                    </div>

                    {/* Materiais de apoio */}
                    <div className="space-y-3">
                        <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                            <BookOpen className="w-5 h-5 text-emerald-600" />
                            Materiais de Estudo
                        </h3>
                        {materials.length === 0 ? (
                            <div className="text-center py-6 border border-dashed border-slate-200 rounded-xl text-xs text-slate-400">
                                Nenhum material cadastrado ainda.
                            </div>
                        ) : (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                {materials.map((material, i) => (
                                    <a
                                        key={i}
                                        href={material.link}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="flex items-center justify-between p-4 bg-white border border-slate-200 rounded-xl hover:border-emerald-300 transition-colors"
                                    >
                                        <div className="flex items-center gap-3 min-w-0">
                                            <div className="w-10 h-10 rounded-lg bg-emerald-50 flex items-center justify-center flex-shrink-0">
                                                {material.type === 'PDF' ? <FileText className="w-5 h-5 text-emerald-600" /> : material.type === 'VIDEO' ? <PlayCircle className="w-5 h-5 text-emerald-600" /> : <ExternalLink className="w-5 h-5 text-emerald-600" />}
                                            </div>
                                            <div className="min-w-0">
                                                <div className="text-sm font-semibold text-slate-900 truncate">{material.title}</div>
                                                <div className="text-[10px] text-slate-500 uppercase mt-0.5">{material.type}</div>
                                            </div>
                                        </div>
                                        <Download className="w-4 h-4 text-slate-400 flex-shrink-0" />
                                    </a>
                                ))}
                            </div>
                        )}
                    </div>
                </div>

                {/* Lista de aulas */}
                <div className="space-y-4">
                    <div className="flex items-center justify-between px-1">
                        <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                            <PlayCircle className="w-5 h-5 text-emerald-600" />
                            Conteúdo do Curso
                        </h3>
                    </div>
                    <div className="relative">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                        <input
                            value={busca}
                            onChange={e => setBusca(e.target.value)}
                            placeholder="Procurar aula (ex.: pedidos, follow-up)"
                            className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-emerald-400"
                        />
                    </div>

                    <div className="space-y-4 lg:max-h-[calc(100vh-220px)] lg:overflow-y-auto pr-1 custom-scrollbar">
                        {modulosFiltrados.length === 0 && (
                            <p className="text-sm text-slate-500 text-center py-6">Nenhuma aula com esse nome.</p>
                        )}
                        {modulosFiltrados.map(m => {
                            const noAr = m.lessons.filter(a => a.youtubeId)
                            const feitasMod = noAr.filter(foiVista).length
                            const aberto = termo !== '' || !fechados.includes(m.title)
                            return (
                                <div key={m.title} className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
                                    <button
                                        onClick={() => setFechados(f => f.includes(m.title) ? f.filter(t => t !== m.title) : [...f, m.title])}
                                        className="w-full flex items-center justify-between gap-3 p-4 text-left hover:bg-slate-50"
                                    >
                                        <div className="min-w-0">
                                            <div className="text-sm font-bold text-slate-900">{m.title}</div>
                                            <div className="text-xs text-slate-500 truncate">{m.subtitle}</div>
                                        </div>
                                        <div className="flex items-center gap-2 flex-shrink-0">
                                            {noAr.length > 0 && <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 rounded-full px-2 py-0.5">{feitasMod}/{noAr.length}</span>}
                                            <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform ${aberto ? '' : '-rotate-90'}`} />
                                        </div>
                                    </button>
                                    {aberto && (
                                        <div className="border-t border-slate-100 p-2 space-y-1">
                                            {m.lessons.map(a => {
                                                const isAtiva = ativa.n === a.n
                                                const emBreve = !a.youtubeId
                                                return (
                                                    <button
                                                        key={a.n}
                                                        disabled={emBreve}
                                                        onClick={() => irPara(a)}
                                                        className={`w-full flex items-center gap-3 rounded-xl p-2 text-left transition-colors ${isAtiva ? 'bg-emerald-50 ring-1 ring-emerald-200' : emBreve ? 'opacity-60 cursor-not-allowed' : 'hover:bg-slate-50'}`}
                                                    >
                                                        <div className="relative w-24 flex-shrink-0 aspect-video rounded-lg overflow-hidden bg-slate-100">
                                                            {a.youtubeId ? (
                                                                // eslint-disable-next-line @next/next/no-img-element
                                                                <img src={thumb(a.youtubeId)} alt="" loading="lazy" className="w-full h-full object-cover" />
                                                            ) : (
                                                                <div className="w-full h-full flex items-center justify-center"><Lock className="w-4 h-4 text-slate-400" /></div>
                                                            )}
                                                            {isAtiva && <div className="absolute inset-0 bg-emerald-600/40 flex items-center justify-center"><PlayCircle className="w-6 h-6 text-white" /></div>}
                                                        </div>
                                                        <div className="flex-1 min-w-0">
                                                            <div className={`text-[13px] font-semibold leading-snug line-clamp-2 ${isAtiva ? 'text-emerald-800' : 'text-slate-800'}`}>
                                                                {a.n < 100 ? `${a.n}. ` : ''}{a.menu === 'Primeira Venda' ? a.title : a.menu}
                                                            </div>
                                                            <div className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-500">
                                                                {emBreve ? <span className="font-semibold text-amber-600">Em breve</span> : <span className="flex items-center gap-1"><Clock className="w-3 h-3" />{a.duration}</span>}
                                                            </div>
                                                        </div>
                                                        {!emBreve && (foiVista(a)
                                                            ? <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0" />
                                                            : <Circle className="w-5 h-5 text-slate-300 flex-shrink-0" />)}
                                                    </button>
                                                )
                                            })}
                                        </div>
                                    )}
                                </div>
                            )
                        })}
                    </div>
                </div>
            </div>
        </div>
    )
}
