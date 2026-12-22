'use client'
import { useEffect, useRef, useState } from 'react'
import { CheckCircle2, Loader2, Mic, Square, Upload, Wand2, X } from 'lucide-react'
import { toast } from 'sonner'
import { toVoiceNote } from '@/lib/audio/voice-note'
import { VoicePlayer } from './VoicePlayer'
import { uploadFunnelAsset } from './upload'
import type { Step } from './model'

const MAX_BYTES = 16 * 1024 * 1024
const MAX_SECONDS = 5 * 60

type Busy = null | 'convertendo' | 'ouvindo'

export function AudioField({ step, onChange }: { step: Step; onChange: (patch: Partial<Step>) => void }) {
    const [busy, setBusy] = useState<Busy>(null)
    const [recording, setRecording] = useState(false)
    const [elapsed, setElapsed] = useState(0)
    const [levels, setLevels] = useState<number[]>([])
    const recorder = useRef<MediaRecorder | null>(null)
    const cleanup = useRef<() => void>(() => { })
    const discard = useRef(false)
    useEffect(() => () => { discard.current = true; cleanup.current() }, [])

    const hint = typeof step.data.hint === 'string' ? step.data.hint : ''
    const oldFormat = !!step.content && !/\.ogg(\?|$)/i.test(step.content)

    /** Converte para mensagem de voz, guarda e pede a transcrição. */
    async function process(file: Blob) {
        setBusy('convertendo')
        try {
            const note = await toVoiceNote(file)
            if (note.seconds > MAX_SECONDS) throw new Error('Use um áudio de até 5 minutos.')
            if (note.blob.size > MAX_BYTES) throw new Error('O áudio passou de 16 MB.')
            const extension = note.converted ? 'ogg' : (file.type.includes('mpeg') ? 'mp3' : file.type.includes('mp4') ? 'm4a' : 'webm')
            const { path, url } = await uploadFunnelAsset(note.blob, extension)
            onChange({ content: url, seconds: note.seconds, transcript: '' })
            if (!note.converted) toast.warning('Este navegador não converte o áudio. Use o Google Chrome para ele chegar como mensagem de voz.')
            setBusy('ouvindo')
            const res = await fetch('/api/funnels/transcribe', {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path }),
            }).then(r => r.ok ? r.json() : null).catch(() => null)
            if (res?.text) onChange({ transcript: res.text })
        } catch (err) {
            toast.error(err instanceof Error ? err.message : 'Não consegui usar este áudio.')
        } finally {
            setBusy(null)
        }
    }

    async function startRecording() {
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
            const chunks: Blob[] = []
            const media = new MediaRecorder(stream)
            const context = new AudioContext()
            const analyser = context.createAnalyser()
            analyser.fftSize = 512
            context.createMediaStreamSource(stream).connect(analyser)
            const samples = new Uint8Array(analyser.fftSize)
            const started = Date.now()
            const timer = setInterval(() => {
                analyser.getByteTimeDomainData(samples)
                const peak = samples.reduce((max, v) => Math.max(max, Math.abs(v - 128)), 0) / 128
                setLevels(prev => [...prev.slice(-39), peak])
                const secs = (Date.now() - started) / 1000
                setElapsed(secs)
                if (secs >= MAX_SECONDS && media.state === 'recording') media.stop()
            }, 100)
            cleanup.current = () => {
                clearInterval(timer)
                stream.getTracks().forEach(t => t.stop())
                void context.close().catch(() => { })
                cleanup.current = () => { }
                if (media.state === 'recording') media.stop()
            }
            media.ondataavailable = e => { if (e.data.size) chunks.push(e.data) }
            media.onstop = () => {
                cleanup.current()
                setRecording(false)
                if (!discard.current && chunks.length) void process(new Blob(chunks, { type: media.mimeType }))
            }
            discard.current = false
            recorder.current = media
            setLevels([])
            setElapsed(0)
            setRecording(true)
            media.start(250)
        } catch {
            toast.error('Não consegui usar o microfone. Libere o microfone no navegador ou envie um arquivo.')
        }
    }

    const stop = (keep: boolean) => { discard.current = !keep; recorder.current?.stop() }

    if (recording) return (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4">
            <div className="flex items-center gap-3">
                <span className="w-3 h-3 rounded-full bg-rose-500 animate-pulse" />
                <span className="text-sm font-semibold text-rose-700 tabular-nums">Gravando {Math.floor(elapsed / 60)}:{String(Math.floor(elapsed % 60)).padStart(2, '0')}</span>
                <div className="flex-1 flex items-center justify-end gap-[2px] h-8 overflow-hidden">
                    {levels.map((v, i) => <span key={i} className="w-1 shrink-0 rounded-full bg-rose-400" style={{ height: `${Math.max(8, Math.min(100, v * 220))}%` }} />)}
                </div>
            </div>
            <div className="flex gap-2 mt-3">
                <button type="button" onClick={() => stop(true)} className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-rose-600 text-white text-sm font-semibold py-2.5 hover:bg-rose-700">
                    <Square className="w-4 h-4 fill-current" /> Parar e usar
                </button>
                <button type="button" onClick={() => stop(false)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 text-sm font-medium px-4 hover:bg-slate-50">
                    <X className="w-4 h-4" /> Cancelar
                </button>
            </div>
        </div>
    )

    if (busy) return (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 flex items-center gap-3 text-sm font-medium text-emerald-800">
            <Loader2 className="w-5 h-5 animate-spin" />
            {busy === 'convertendo' ? 'Transformando em mensagem de voz...' : 'A IA está ouvindo seu áudio...'}
        </div>
    )

    const fileInput = (
        <input type="file" accept="audio/*,.ogg,.opus,.m4a,.mp3" className="hidden"
            onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void process(file) }} />
    )

    if (!step.content) return (
        <div className="space-y-2">
            {hint && <p className="text-xs text-slate-500">💡 {hint}</p>}
            <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={startRecording}
                    className="flex flex-col items-center gap-2 rounded-xl bg-gradient-to-br from-emerald-500 to-emerald-700 text-white py-5 shadow-sm hover:shadow-md transition-shadow">
                    <Mic className="w-6 h-6" /> <span className="text-sm font-semibold">Gravar agora</span>
                </button>
                <label className="flex flex-col items-center gap-2 rounded-xl border-2 border-dashed border-slate-300 text-slate-600 py-5 cursor-pointer hover:border-emerald-400 hover:text-emerald-700">
                    <Upload className="w-6 h-6" /> <span className="text-sm font-semibold">Enviar arquivo</span>
                    {fileInput}
                </label>
            </div>
            <p className="text-[11px] text-slate-400">Chega no WhatsApp como áudio gravado na hora, mesmo que você envie um MP3.</p>
        </div>
    )

    return (
        <div className="space-y-3">
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                <VoicePlayer key={step.content} src={step.content} seconds={step.seconds} />
            </div>
            {oldFormat ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                    Este áudio é um arquivo antigo e pode chegar como arquivo de música.
                    <button type="button" className="mt-2 flex items-center gap-1.5 font-semibold text-amber-900 underline"
                        onClick={() => fetch(step.content).then(r => r.blob()).then(process).catch(() => toast.error('Não consegui baixar o áudio.'))}>
                        <Wand2 className="w-3.5 h-3.5" /> Transformar em mensagem de voz
                    </button>
                </div>
            ) : (
                <p className="flex items-center gap-1.5 text-xs font-medium text-emerald-700"><CheckCircle2 className="w-4 h-4" /> Vai chegar como mensagem de voz, gravada na hora.</p>
            )}
            <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">O que o áudio diz (a IA lê isto para responder dúvidas)</label>
                <textarea value={step.transcript} onChange={e => onChange({ transcript: e.target.value })} rows={3}
                    placeholder="Escreva em poucas palavras o que você falou."
                    className="w-full rounded-lg border border-slate-200 bg-white p-2.5 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500/40" />
            </div>
            <div className="flex gap-2">
                <button type="button" onClick={startRecording} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                    <Mic className="w-3.5 h-3.5" /> Gravar de novo
                </button>
                <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" /> Trocar arquivo
                    {fileInput}
                </label>
            </div>
        </div>
    )
}
