'use client'
import { useState } from 'react'
import { Image as ImageIcon, Loader2, Upload, Video } from 'lucide-react'
import { toast } from 'sonner'
import { uploadFunnelAsset } from './upload'
import type { Step } from './model'

const RULES = {
    image: { accept: 'image/jpeg,image/png', types: ['image/jpeg', 'image/png'], max: 5, name: 'JPG ou PNG' },
    video: { accept: 'video/mp4', types: ['video/mp4'], max: 16, name: 'MP4' },
} as const

export function MediaField({ step, onChange }: { step: Step; onChange: (patch: Partial<Step>) => void }) {
    const kind = step.type === 'video' ? 'video' : 'image'
    const rule = RULES[kind]
    const [busy, setBusy] = useState(false)
    const hint = typeof step.data.hint === 'string' ? step.data.hint : ''

    async function send(file: File) {
        if (!(rule.types as readonly string[]).includes(file.type)) return toast.error(`Envie um arquivo ${rule.name}.`)
        if (file.size > rule.max * 1024 * 1024) return toast.error(`O WhatsApp aceita até ${rule.max} MB.`)
        setBusy(true)
        try {
            const { url } = await uploadFunnelAsset(file, kind === 'video' ? 'mp4' : file.type === 'image/png' ? 'png' : 'jpg')
            onChange({ content: url })
        } catch (err) {
            toast.error(err instanceof Error ? err.message : 'Não consegui enviar o arquivo.')
        } finally {
            setBusy(false)
        }
    }

    const Icon = kind === 'video' ? Video : ImageIcon
    const input = <input type="file" accept={rule.accept} className="hidden" disabled={busy}
        onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void send(file) }} />

    return (
        <div className="space-y-3">
            {step.content ? (
                <div className="flex items-end gap-3">
                    {kind === 'image'
                        // eslint-disable-next-line @next/next/no-img-element
                        ? <img src={step.content} alt="Foto do funil" className="max-h-48 rounded-xl border border-slate-200" />
                        : <video src={step.content} controls preload="metadata" className="max-h-48 rounded-xl border border-slate-200 bg-black" />}
                    <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">
                        {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />} Trocar
                        {input}
                    </label>
                </div>
            ) : (
                <label className="flex flex-col items-center gap-2 rounded-xl border-2 border-dashed border-slate-300 text-slate-600 py-6 cursor-pointer hover:border-emerald-400 hover:text-emerald-700">
                    {busy ? <Loader2 className="w-7 h-7 animate-spin" /> : <Icon className="w-7 h-7" />}
                    <span className="text-sm font-semibold">{busy ? 'Enviando...' : kind === 'video' ? 'Enviar vídeo' : 'Enviar foto'}</span>
                    <span className="text-[11px] text-slate-400">{rule.name}, até {rule.max} MB{hint ? ` · ${hint}` : ''}</span>
                    {input}
                </label>
            )}
            <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Legenda (opcional)</label>
                <input value={step.caption} onChange={e => onChange({ caption: e.target.value })} placeholder="Texto que aparece embaixo"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500/40" />
            </div>
        </div>
    )
}
