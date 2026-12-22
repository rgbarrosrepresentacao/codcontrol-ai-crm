'use client'
import { useRef, useState } from 'react'
import { Mic, Pause, Play } from 'lucide-react'
import { cn } from '@/lib/utils'

const fmt = (s: number) => (!isFinite(s) || s <= 0 ? '0:00' : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`)

/** Barrinhas da mensagem de voz (desenho fixo para cada endereço). */
const bars = (seed: string) => {
    let n = 7
    for (let i = 0; i < seed.length; i++) n = (n * 31 + seed.charCodeAt(i)) % 9973
    return Array.from({ length: 32 }, () => { n = (n * 137 + 71) % 9973; return 20 + (n % 80) })
}

/** Player com cara de mensagem de voz do WhatsApp. Use key={src} para zerar quando o áudio mudar. */
export function VoicePlayer({ src, seconds, className }: { src: string; seconds?: number; className?: string }) {
    const audio = useRef<HTMLAudioElement>(null)
    const [playing, setPlaying] = useState(false)
    const [time, setTime] = useState(0)
    const [duration, setDuration] = useState(seconds || 0)

    const toggle = () => {
        const el = audio.current
        if (!el || !src) return
        if (playing) el.pause()
        else void el.play()
    }
    const progress = duration ? time / duration : 0

    return (
        <div className={cn('flex items-center gap-2.5 min-w-0', className)}>
            <audio ref={audio} src={src || undefined} preload="metadata"
                onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
                onEnded={() => { setPlaying(false); setTime(0) }}
                onTimeUpdate={e => setTime(e.currentTarget.currentTime)}
                onLoadedMetadata={e => { if (isFinite(e.currentTarget.duration)) setDuration(e.currentTarget.duration) }} />
            <span className="relative shrink-0">
                <span className="w-9 h-9 rounded-full bg-gradient-to-br from-emerald-400 to-emerald-600 text-white flex items-center justify-center"><Mic className="w-4 h-4" /></span>
            </span>
            <button type="button" onClick={toggle} disabled={!src} aria-label={playing ? 'Pausar' : 'Ouvir'}
                className="shrink-0 text-slate-500 hover:text-slate-800 disabled:opacity-40">
                {playing ? <Pause className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5 fill-current" />}
            </button>
            <div className="flex-1 min-w-0">
                <div className="flex items-center gap-[2px] h-6">
                    {bars(src || 'vazio').map((h, i, all) => (
                        <span key={i} style={{ height: `${h}%` }}
                            className={cn('flex-1 rounded-full', i / all.length < progress ? 'bg-emerald-600' : 'bg-slate-300')} />
                    ))}
                </div>
                <div className="text-[10px] text-slate-500 leading-none mt-0.5">{fmt(time || duration)}</div>
            </div>
        </div>
    )
}
