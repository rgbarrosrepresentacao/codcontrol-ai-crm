'use client'
import { useState, useEffect } from 'react'
import { supabase } from '@/lib/supabase'
import { toast } from 'sonner'
import { Bot, User, Save, Loader2, Bell, Shield, Eye, EyeOff, Phone, ToggleLeft, ToggleRight, CheckCircle2 } from 'lucide-react'
import Link from 'next/link'
import { PageShell, PageHeader, cardClass, buttonClass } from '@/components/ui/page'

const labelCls = 'block text-[13px] font-medium text-slate-700 mb-1.5'
const inputCls = 'w-full bg-slate-50 border border-slate-200 rounded-lg px-3 h-10 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition-colors'

export default function ConfiguracoesPage() {
    const [profile, setProfile] = useState<any>(null)
    const [loading, setLoading] = useState(true)
    const [saving, setSaving] = useState(false)
    const [name, setName] = useState('')
    const [email, setEmail] = useState('')
    const [newPassword, setNewPassword] = useState('')
    const [showPassword, setShowPassword] = useState(false)
    const [changingPassword, setChangingPassword] = useState(false)
    const [vapiKey, setVapiKey] = useState('')

    // Alertas de vendas
    const [notifPhone, setNotifPhone] = useState('')
    const [notifEnabled, setNotifEnabled] = useState(false)
    const [savingNotif, setSavingNotif] = useState(false)
    const [notifSaved, setNotifSaved] = useState(false)

    useEffect(() => {
        const load = async () => {
            const { data: { user } } = await supabase.auth.getUser()
            if (!user) return
            const { data: p } = await supabase.from('profiles').select('*, plans(name)').eq('id', user.id).single()
            setProfile(p)
            setName(p?.name || '')
            setEmail(user.email || '')
            setVapiKey(p?.vapi_api_key || '')
            setNotifPhone(p?.notification_whatsapp || '')
            setNotifEnabled(p?.sale_notifications_enabled ?? false)
            setLoading(false)
        }
        load()
    }, [])

    const saveProfile = async () => {
        setSaving(true)
        try {
            const { data: { user } } = await supabase.auth.getUser()
            if (!user) return
            await supabase.from('profiles').update({ name }).eq('id', user.id)
            toast.success('Perfil atualizado!')
        } catch {
            toast.error('Erro ao salvar perfil')
        } finally {
            setSaving(false)
        }
    }

    const changePassword = async () => {
        if (!newPassword || newPassword.length < 6) { toast.error('Senha deve ter pelo menos 6 caracteres'); return }
        setChangingPassword(true)
        const { error } = await supabase.auth.updateUser({ password: newPassword })
        if (error) toast.error(error.message)
        else { toast.success('Senha alterada com sucesso!'); setNewPassword('') }
        setChangingPassword(false)
    }

    const saveNotifications = async () => {
        setSavingNotif(true)
        setNotifSaved(false)
        try {
            const res = await fetch('/api/notifications/save', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    notification_whatsapp: notifPhone,
                    sale_notifications_enabled: notifEnabled,
                }),
            })
            const data = await res.json()
            if (!res.ok) {
                toast.error(data.error || 'Erro ao salvar configurações')
            } else {
                setNotifSaved(true)
                toast.success('Configurações de alerta salvas!')
                setTimeout(() => setNotifSaved(false), 3000)
            }
        } catch {
            toast.error('Erro de conexão. Tente novamente.')
        } finally {
            setSavingNotif(false)
        }
    }

    const formatPhone = (val: string) => {
        // Formata visualmente ex: 11 99999-8888
        const digits = val.replace(/\D/g, '').slice(0, 13)
        return digits
    }

    if (loading) return <div className="p-8 flex items-center justify-center h-64"><Loader2 className="w-6 h-6 text-emerald-600 animate-spin" /></div>

    return (
        <PageShell className="max-w-3xl">
            <PageHeader title="Configurações" description="Seu perfil, os alertas de venda e a sua senha." />

            {/* Perfil */}
            <section className={`${cardClass} p-5 sm:p-6 space-y-4`}>
                <h2 className="font-semibold text-slate-900 flex items-center gap-2"><User className="w-4 h-4 text-emerald-600" />Perfil</h2>

                <div className="flex items-center gap-4">
                    <div className="w-14 h-14 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center font-semibold text-lg shrink-0">
                        {name.slice(0, 2).toUpperCase() || 'U'}
                    </div>
                    <div className="min-w-0">
                        <div className="font-medium text-slate-900 truncate">{name || 'Usuário'}</div>
                        <div className="text-slate-500 text-sm truncate">{email}</div>
                        <span className="inline-block mt-1 px-2 py-0.5 bg-emerald-50 text-emerald-700 text-xs font-medium rounded-md">
                            Plano {(profile as any)?.plans?.name || 'Básico'}
                        </span>
                    </div>
                </div>

                <div>
                    <label className={labelCls}>Nome completo</label>
                    <input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
                </div>
                <div>
                    <label className={labelCls}>E-mail</label>
                    <input value={email} disabled className={`${inputCls} text-slate-500 cursor-not-allowed`} />
                    <p className="text-xs text-slate-500 mt-1">O e-mail não pode ser trocado.</p>
                </div>
                <button onClick={saveProfile} disabled={saving} className={buttonClass.primary}>
                    {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                    {saving ? 'Salvando...' : 'Salvar perfil'}
                </button>
            </section>

            {/* Alertas de venda */}
            <section className={`${cardClass} p-5 sm:p-6 space-y-4`}>
                <div className="flex items-start justify-between gap-3">
                    <div>
                        <h2 className="font-semibold text-slate-900 flex items-center gap-2">
                            <Bell className="w-4 h-4 text-emerald-600" />
                            Alertas de venda no WhatsApp
                        </h2>
                        <p className="text-slate-500 text-sm mt-1">
                            Receba o resumo do pedido no seu WhatsApp sempre que um cliente fechar uma compra no chat.
                        </p>
                    </div>
                    <button
                        onClick={() => setNotifEnabled(v => !v)}
                        className={`shrink-0 flex items-center gap-1.5 px-3 h-8 rounded-lg text-xs font-medium border transition-colors ${notifEnabled
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                            : 'bg-slate-100 border-slate-200 text-slate-500'
                        }`}
                    >
                        {notifEnabled
                            ? <><ToggleRight className="w-4 h-4" /> Ligado</>
                            : <><ToggleLeft className="w-4 h-4" /> Desligado</>
                        }
                    </button>
                </div>

                <div>
                    <label className={labelCls}>
                        <Phone className="w-3.5 h-3.5 inline mr-1 text-emerald-600" />
                        Seu WhatsApp pessoal (com DDD, sem +55)
                    </label>
                    <input
                        value={notifPhone}
                        onChange={(e) => setNotifPhone(formatPhone(e.target.value))}
                        placeholder="Ex: 11999998888"
                        maxLength={13}
                        inputMode="numeric"
                        className={`${inputCls} font-mono tracking-wider`}
                    />
                    <p className="text-xs text-slate-500 mt-1.5">
                        Digite só os números. Ex: para (11) 99999-8888 digite <span className="font-mono text-slate-700">11999998888</span>
                    </p>
                </div>

                <div className="bg-[#F2EFEA] rounded-lg p-4">
                    <p className="text-xs text-slate-600 font-medium mb-2">Exemplo do alerta que você vai receber:</p>
                    <div className="bg-[#D9FDD3] rounded-lg rounded-tl-none p-3 text-[13px] text-slate-800 leading-relaxed whitespace-pre-wrap max-w-sm shadow-[0_1px_1px_rgba(0,0,0,0.06)]">{`🔔 *PEDIDO CONFIRMADO NO CHAT!*

📅 *ENTREGA PARA:* 25/04 (Sábado)
👤 *CLIENTE:* João Silva
📱 *TELEFONE:* 11988887777
📦 *PEDIDO:* 2x Produto X
📍 *ENDEREÇO:* Rua das Flores, 123
🏘️ *BAIRRO:* Centro
🏙️ *CIDADE:* São Paulo - SP
📮 *CEP:* 01310-100`}
                    </div>
                    <p className="text-xs text-slate-500 mt-2">Enviado sozinho quando a IA fecha uma venda.</p>
                </div>

                <button
                    onClick={saveNotifications}
                    disabled={savingNotif}
                    className={`${buttonClass.primary} w-full h-10`}
                >
                    {savingNotif
                        ? <><Loader2 className="w-4 h-4 animate-spin" /> Salvando...</>
                        : notifSaved
                            ? <><CheckCircle2 className="w-4 h-4" /> Salvo!</>
                            : <><Save className="w-4 h-4" /> Salvar alertas</>
                    }
                </button>
            </section>

            {/* A conexão com o Claude agora tem menu próprio */}
            <Link href="/dashboard/claude" className={`${cardClass} p-5 sm:p-6 flex items-center justify-between gap-4 hover:bg-slate-50 transition-colors`}>
                <span>
                    <span className="font-semibold text-slate-900 flex items-center gap-2"><Bot className="w-4 h-4 text-emerald-600" />Conectar com o Claude</span>
                    <span className="block text-slate-500 text-sm mt-1">Os links de conexão agora ficam no menu “Conectar Claude”.</span>
                </span>
                <span className="text-sm font-medium text-emerald-700 shrink-0">Abrir →</span>
            </Link>

            {/* Senha */}
            <section className={`${cardClass} p-5 sm:p-6 space-y-4`}>
                <h2 className="font-semibold text-slate-900 flex items-center gap-2"><Shield className="w-4 h-4 text-emerald-600" />Segurança</h2>
                <div>
                    <label className={labelCls}>Nova senha</label>
                    <div className="relative">
                        <input
                            type={showPassword ? 'text' : 'password'}
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            placeholder="••••••••"
                            className={`${inputCls} pr-10`}
                        />
                        <button onClick={() => setShowPassword(!showPassword)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700">
                            {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                    </div>
                </div>
                <button onClick={changePassword} disabled={changingPassword || !newPassword} className={buttonClass.secondary}>
                    {changingPassword ? <Loader2 className="w-4 h-4 animate-spin" /> : <Shield className="w-4 h-4" />}
                    Trocar senha
                </button>
            </section>
        </PageShell>
    )
}
