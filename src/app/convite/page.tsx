'use client'
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { Bot, Eye, EyeOff, Loader2, Lock, Mail, User } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { passwordStrength } from '@/lib/password-strength'
import { checkAccept, MIN_PASSWORD } from '@/services/team/team'

const fieldClass = 'w-full bg-slate-50 border border-slate-200 rounded-lg pl-10 pr-4 py-2.5 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500 transition text-sm'

/** Link do convite: /convite#código (o código não vai para o endereço que o servidor vê). */
export default function ConvitePage() {
    const token = useRef('')
    const [ownerName, setOwnerName] = useState('')
    const [error, setError] = useState('')
    const [checking, setChecking] = useState(true)
    const [loggedAs, setLoggedAs] = useState('')
    const [form, setForm] = useState({ name: '', email: '', password: '' })
    const [show, setShow] = useState(false)
    const [saving, setSaving] = useState(false)

    useEffect(() => {
        const code = window.location.hash.slice(1)
        token.current = code
        void (async () => {
            const res = await fetch('/api/team/invite', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: code }) })
            const data = await res.json().catch(() => ({}))
            if (!res.ok) setError(data.error || 'Este convite não vale mais.')
            else { setOwnerName(data.ownerName); setForm(f => ({ ...f, name: data.name || '' })) }
            setChecking(false)
            const { data: { user } } = await supabase.auth.getUser()
            setLoggedAs(user?.email || '')
        })()
    }, [])

    async function submit(e: React.FormEvent) {
        e.preventDefault()
        const input = checkAccept({ token: token.current, ...form })
        if (!input.ok) { toast.error(input.error); return }
        setSaving(true)
        const res = await fetch('/api/team/accept', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input.data) })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) { setSaving(false); toast.error(data.error || 'Não deu certo. Tente de novo.'); return }
        const { error: signInError } = await supabase.auth.signInWithPassword({ email: input.data.email, password: input.data.password })
        window.location.href = signInError ? '/login' : '/dashboard/chat'
    }

    const strength = passwordStrength(form.password)

    return (
        <div className="min-h-screen gradient-hero flex items-center justify-center p-4">
            <div className="w-full max-w-md">
                <div className="text-center mb-6">
                    <div className="inline-flex items-center gap-2 mb-4">
                        <div className="w-10 h-10 rounded-xl bg-emerald-600 flex items-center justify-center">
                            <Bot className="w-6 h-6 text-white" />
                        </div>
                        <span className="font-bold text-xl text-slate-900">CodControl AI CRM</span>
                    </div>
                    {ownerName && !error && (
                        <>
                            <h1 className="text-2xl font-bold text-slate-900 mb-1">Você foi convidado</h1>
                            <p className="text-slate-500 text-sm">{ownerName} quer que você atenda os clientes junto. Crie seu acesso:</p>
                        </>
                    )}
                </div>

                <div className="bg-white border border-slate-200 shadow-lg rounded-2xl p-6 sm:p-8">
                    {checking ? (
                        <div className="h-32 flex items-center justify-center"><Loader2 className="w-6 h-6 animate-spin text-emerald-600" /></div>
                    ) : error ? (
                        <div className="text-center space-y-3">
                            <p className="text-slate-700">{error}</p>
                            <Link href="/login" className="text-sm text-emerald-700 font-semibold hover:underline">Já tenho acesso, entrar</Link>
                        </div>
                    ) : (
                        <form onSubmit={submit} className="space-y-4">
                            {loggedAs && (
                                <p className="text-xs rounded-lg bg-amber-50 text-amber-800 px-3 py-2">
                                    Este aparelho está com a conta {loggedAs} aberta. Depois de criar, ele passa a usar o acesso novo.
                                </p>
                            )}
                            <label className="block">
                                <span className="block text-sm font-medium text-slate-700 mb-1.5">Seu nome</span>
                                <span className="relative block">
                                    <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                                    <input className={fieldClass} value={form.name} maxLength={60} autoComplete="name" onChange={e => setForm({ ...form, name: e.target.value })} />
                                </span>
                            </label>
                            <label className="block">
                                <span className="block text-sm font-medium text-slate-700 mb-1.5">Seu e-mail</span>
                                <span className="relative block">
                                    <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                                    <input type="email" className={fieldClass} value={form.email} autoComplete="email" placeholder="seu@email.com" onChange={e => setForm({ ...form, email: e.target.value })} />
                                </span>
                            </label>
                            <label className="block">
                                <span className="block text-sm font-medium text-slate-700 mb-1.5">Crie uma senha (mínimo {MIN_PASSWORD})</span>
                                <span className="relative block">
                                    <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                                    <input type={show ? 'text' : 'password'} className={fieldClass} value={form.password} autoComplete="new-password" onChange={e => setForm({ ...form, password: e.target.value })} />
                                    <button type="button" aria-label={show ? 'Esconder senha' : 'Mostrar senha'} onClick={() => setShow(!show)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400">
                                        {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                    </button>
                                </span>
                                {form.password && <span className="block text-xs text-slate-500 mt-1">Senha: {strength.texto}</span>}
                            </label>
                            <button type="submit" disabled={saving} className="w-full h-11 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60">
                                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : null} Entrar na equipe
                            </button>
                        </form>
                    )}
                </div>
            </div>
        </div>
    )
}
