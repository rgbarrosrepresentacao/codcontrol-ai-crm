'use client'
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'

const REDUCED_QUERY = '(prefers-reduced-motion: reduce)'

/** O usuário pediu menos movimento no aparelho? */
export function useReducedMotion(): boolean {
    return useSyncExternalStore(
        onChange => {
            const mq = window.matchMedia(REDUCED_QUERY)
            mq.addEventListener('change', onChange)
            return () => mq.removeEventListener('change', onChange)
        },
        () => window.matchMedia(REDUCED_QUERY).matches,
        () => false,
    )
}

/** Fica `true` enquanto o elemento está visível na tela. */
export function useInView<T extends Element>(threshold = 0.35) {
    const ref = useRef<T | null>(null)
    const [inView, setInView] = useState(false)
    useEffect(() => {
        const el = ref.current
        if (!el) return
        const io = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold })
        io.observe(el)
        return () => io.disconnect()
    }, [threshold])
    return { ref, inView }
}

/**
 * Linha do tempo de uma animação "em câmera lenta": avança de um passo para o
 * outro conforme a duração de cada um, só enquanto `playing`, e recomeça no fim.
 * Com movimento reduzido, fica parada no último passo (tudo à mostra).
 */
export function useTimeline(durations: number[], playing: boolean, reduced: boolean) {
    const [step, setStep] = useState(0)
    const last = durations.length - 1
    useEffect(() => {
        if (reduced || !playing) return
        const t = setTimeout(() => setStep(s => (s >= last ? 0 : s + 1)), durations[step] ?? 2000)
        return () => clearTimeout(t)
    }, [step, playing, reduced, last, durations])
    return [reduced ? last : step, setStep] as const
}

/** Texto aparecendo letra por letra, devagar. */
export function useTyping(text: string, active: boolean, speedMs = 38, reduced = false) {
    const [count, setCount] = useState(0)
    useEffect(() => {
        if (!active || reduced) return
        let i = 0
        const id = setInterval(() => {
            i += 1
            setCount(i)
            if (i >= text.length) clearInterval(id)
        }, speedMs)
        return () => { clearInterval(id); setCount(0) }
    }, [text, active, speedMs, reduced])
    if (!active) return { shown: '', done: false }
    if (reduced) return { shown: text, done: true }
    return { shown: text.slice(0, count), done: count >= text.length }
}

/** Aparece suavemente quando entra na tela (uma vez só). */
export function Reveal({ children, delay = 0, className = '' }: { children: ReactNode; delay?: number; className?: string }) {
    const ref = useRef<HTMLDivElement | null>(null)
    const [shown, setShown] = useState(false)
    useEffect(() => {
        const el = ref.current
        if (!el) return
        const io = new IntersectionObserver(([e]) => {
            if (e.isIntersecting) { setShown(true); io.disconnect() }
        }, { threshold: 0.15 })
        io.observe(el)
        return () => io.disconnect()
    }, [])
    return (
        <div ref={ref} className={`lp-reveal ${shown ? 'is-in' : ''} ${className}`} style={{ transitionDelay: `${delay}ms` }}>
            {children}
        </div>
    )
}
