'use client'
import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { affiliateFromInput, affiliateLink } from '@/lib/affiliate'

/** O afiliado cola o link da Kiwify e recebe o link do CodControl, com o teste grátis. */
export function LinkGenerator() {
    const [input, setInput] = useState('')
    const [copied, setCopied] = useState('')
    const id = affiliateFromInput(input)
    const link = id ? affiliateLink(id, window.location.origin) : ''

    return (
        <div className="mt-4 space-y-3">
            <label className="block">
                <span className="text-sm font-semibold">Cole aqui o seu link da Kiwify</span>
                <input
                    value={input}
                    onChange={e => setInput(e.target.value)}
                    placeholder="https://pay.kiwify.com.br/...?afid=..."
                    inputMode="url"
                    autoCapitalize="none"
                    autoCorrect="off"
                    className="mt-1 w-full rounded-xl border border-black/15 bg-white px-4 py-3 text-base text-[var(--lp-text)] outline-none focus:border-[var(--lp-emerald)]"
                />
            </label>
            {input.trim() && !id && (
                <p className="text-sm text-rose-700">Não achei o seu código. Cole o link que a Kiwify mostra em “Ver links” (ele tem <b>afid=</b> no meio).</p>
            )}
            {link && (
                <div className="rounded-xl bg-[var(--lp-ink)] p-4 text-[var(--lp-on-dark)]">
                    <p className="text-xs uppercase tracking-widest text-[var(--lp-mint)]">Seu link de divulgação</p>
                    <p className="mt-1 break-all font-semibold">{link}</p>
                    <button
                        type="button"
                        onClick={() => navigator.clipboard.writeText(link).then(() => setCopied(link)).catch(() => { /* o link fica à mostra para copiar */ })}
                        className="mt-3 inline-flex items-center gap-2 rounded-full bg-[var(--lp-emerald)] px-4 py-2 text-sm font-bold text-[var(--lp-ink)]"
                    >
                        {copied === link ? <><Check className="h-4 w-4" /> Copiado</> : <><Copy className="h-4 w-4" /> Copiar link</>}
                    </button>
                </div>
            )}
        </div>
    )
}
