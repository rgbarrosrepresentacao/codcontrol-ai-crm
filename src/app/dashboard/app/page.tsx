'use client'
import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { QRCodeSVG } from 'qrcode.react'
import { Download, Smartphone, Bell, BellOff, Loader2, CheckCircle2, Send, Apple, MonitorSmartphone, ShieldCheck } from 'lucide-react'
import { PageShell, PageHeader, cardClass, buttonClass } from '@/components/ui/page'
import { cn } from '@/lib/utils'

/** Onde fica o APK. Para trocar de versão basta substituir o arquivo (o nome não muda). */
const APK_URL = '/downloads/codcontrol-crm.apk'

interface InstallPromptEvent extends Event {
    prompt: () => Promise<void>
    userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
    const padding = '='.repeat((4 - (base64.length % 4)) % 4)
    const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'))
    const out = new Uint8Array(new ArrayBuffer(raw.length))
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
    return out
}

function Switch({ on, onChange, disabled, label }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }) {
    return (
        <button
            type="button"
            role="switch"
            aria-checked={on}
            aria-label={label}
            disabled={disabled}
            onClick={() => onChange(!on)}
            className={cn('relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50', on ? 'bg-emerald-600' : 'bg-slate-300')}
        >
            <span className={cn('inline-block h-5 w-5 rounded-full bg-white shadow transition-transform', on ? 'translate-x-5' : 'translate-x-0.5')} />
        </button>
    )
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
    return (
        <li className="flex gap-3">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-xs font-semibold text-emerald-700">{n}</span>
            <span className="text-sm text-slate-600 leading-6">{children}</span>
        </li>
    )
}

export default function AppNoCelularPage() {
    const [origin, setOrigin] = useState('')
    const [isAndroid, setIsAndroid] = useState(false)
    const [isIos, setIsIos] = useState(false)
    const [inApp, setInApp] = useState(false)
    const [apkReady, setApkReady] = useState<boolean | null>(null)
    const [installEvt, setInstallEvt] = useState<InstallPromptEvent | null>(null)

    // Avisos
    const [pushSupported, setPushSupported] = useState(true)
    const [permission, setPermission] = useState<NotificationPermission>('default')
    const [subscription, setSubscription] = useState<PushSubscription | null>(null)
    const [notifyMessages, setNotifyMessages] = useState(true)
    const [notifySales, setNotifySales] = useState(true)
    const [busy, setBusy] = useState(false)

    const saveSubscription = useCallback(async (sub: PushSubscription, prefs?: { notifyMessages?: boolean; notifySales?: boolean }) => {
        const res = await fetch('/api/push/subscribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ subscription: sub.toJSON(), ...prefs }),
        })
        if (!res.ok) throw new Error('falha ao salvar')
        const data = await res.json()
        setNotifyMessages(data.notifyMessages)
        setNotifySales(data.notifySales)
    }, [])

    useEffect(() => {
        setOrigin(window.location.origin)
        const ua = navigator.userAgent
        setIsAndroid(/android/i.test(ua))
        setIsIos(/iphone|ipad|ipod/i.test(ua))
        setInApp(window.matchMedia('(display-mode: standalone)').matches || document.referrer.startsWith('android-app://'))

        fetch(APK_URL, { method: 'HEAD' }).then(r => setApkReady(r.ok)).catch(() => setApkReady(false))

        const onPrompt = (e: Event) => { e.preventDefault(); setInstallEvt(e as InstallPromptEvent) }
        window.addEventListener('beforeinstallprompt', onPrompt)

        const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
        setPushSupported(supported)
        if (supported) {
            setPermission(Notification.permission)
            navigator.serviceWorker.ready.then(async (reg) => {
                const sub = await reg.pushManager.getSubscription()
                if (sub) {
                    setSubscription(sub)
                    saveSubscription(sub).catch(() => { /* mostra como está */ })
                }
            }).catch(() => setPushSupported(false))
        }
        return () => window.removeEventListener('beforeinstallprompt', onPrompt)
    }, [saveSubscription])

    const activate = async () => {
        setBusy(true)
        try {
            const perm = await Notification.requestPermission()
            setPermission(perm)
            if (perm !== 'granted') {
                toast.error('Os avisos foram bloqueados. Libere nas configurações do celular ou do navegador.')
                return
            }
            const res = await fetch('/api/push/config')
            if (!res.ok) throw new Error('sem chave')
            const { publicKey } = await res.json()
            const reg = await navigator.serviceWorker.ready
            const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) })
            await saveSubscription(sub, { notifyMessages: true, notifySales: true })
            setSubscription(sub)
            toast.success('Avisos ligados neste aparelho!')
        } catch {
            toast.error('Não deu para ligar os avisos agora. Tente de novo.')
        } finally {
            setBusy(false)
        }
    }

    const deactivate = async () => {
        if (!subscription) return
        setBusy(true)
        try {
            await fetch('/api/push/unsubscribe', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ endpoint: subscription.endpoint }),
            })
            await subscription.unsubscribe().catch(() => false)
            setSubscription(null)
            toast.success('Avisos desligados neste aparelho.')
        } finally {
            setBusy(false)
        }
    }

    const changePref = async (key: 'notifyMessages' | 'notifySales', value: boolean) => {
        if (!subscription) return
        setBusy(true)
        try {
            await saveSubscription(subscription, { [key]: value })
        } catch {
            toast.error('Não deu para salvar. Tente de novo.')
        } finally {
            setBusy(false)
        }
    }

    const sendTest = async () => {
        setBusy(true)
        try {
            const res = await fetch('/api/push/test', { method: 'POST' })
            const data = await res.json().catch(() => ({}))
            if (data.ok) toast.success('Aviso de teste enviado. Ele chega em alguns segundos.')
            else toast.error('O aviso de teste não saiu. Desligue e ligue os avisos de novo.')
        } finally {
            setBusy(false)
        }
    }

    const installNow = async () => {
        if (!installEvt) return
        await installEvt.prompt()
        const choice = await installEvt.userChoice
        if (choice.outcome === 'accepted') toast.success('App instalado! Procure o ícone CodControl no celular.')
        setInstallEvt(null)
    }

    const pageUrl = origin ? `${origin}/dashboard/app` : ''
    const pushOn = Boolean(subscription) && permission === 'granted'

    return (
        <PageShell>
            <PageHeader
                title="App no celular"
                description="Instale o CodControl no celular e receba um aviso a cada mensagem nova e a cada venda, sem precisar abrir o site."
            />

            {inApp && (
                <div className="mb-5 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    Você já está usando o app. Agora é só ligar os avisos abaixo.
                </div>
            )}

            <div className="grid gap-5 lg:grid-cols-2">
                {/* APK */}
                <section className={cn(cardClass, 'p-5')}>
                    <div className="flex items-start gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700"><Smartphone className="h-5 w-5" /></div>
                        <div>
                            <h2 className="text-base font-semibold text-slate-900">APK para o celular (Android)</h2>
                            <p className="mt-0.5 text-sm text-slate-500">O mesmo CRM, com ícone próprio na tela do celular.</p>
                        </div>
                    </div>

                    {apkReady === false ? (
                        <p className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">O arquivo do app está sendo preparado. Enquanto isso, use “Instalar pelo navegador” abaixo — funciona igual.</p>
                    ) : (
                        <a href={APK_URL} download className={cn(buttonClass.primary, 'mt-4 w-full justify-center sm:w-auto')}>
                            <Download className="h-4 w-4" /> Baixar o app (APK)
                        </a>
                    )}

                    <ol className="mt-5 space-y-2.5">
                        <Step n={1}>Toque em <b>Baixar o app</b> no celular Android.</Step>
                        <Step n={2}>Abra o arquivo baixado. Se o celular pedir, toque em <b>Configurações</b> e ligue <b>Permitir desta fonte</b>.</Step>
                        <Step n={3}>Toque em <b>Instalar</b>. Se aparecer um aviso do Google Play Protect, toque em <b>Instalar mesmo assim</b>.</Step>
                        <Step n={4}>Abra o app <b>CodControl</b>, entre com seu e-mail e senha e ligue os avisos.</Step>
                    </ol>

                    {!isAndroid && pageUrl && (
                        <div className="mt-5 flex items-center gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
                            <div className="rounded-md bg-white p-2"><QRCodeSVG value={pageUrl} size={96} /></div>
                            <p className="text-sm text-slate-600">Está no computador? Aponte a câmera do celular para este código: ele abre esta página no celular para baixar o app.</p>
                        </div>
                    )}

                    <p className="mt-4 flex items-start gap-2 text-xs text-slate-400">
                        <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        O app é oficial do CodControl e só abre o site {origin.replace(/^https?:\/\//, '') || 'do CRM'}. Ele não lê seus arquivos nem suas outras conversas.
                    </p>
                </section>

                {/* Avisos */}
                <section className={cn(cardClass, 'p-5')}>
                    <div className="flex items-start gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700"><Bell className="h-5 w-5" /></div>
                        <div>
                            <h2 className="text-base font-semibold text-slate-900">Avisos neste aparelho</h2>
                            <p className="mt-0.5 text-sm text-slate-500">Ligue em cada celular ou computador onde quer receber os avisos.</p>
                        </div>
                    </div>

                    {!pushSupported ? (
                        <p className="mt-4 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">
                            {isIos
                                ? 'No iPhone, os avisos só funcionam depois de instalar: toque em Compartilhar e depois em “Adicionar à Tela de Início”. Abra pelo ícone e volte aqui.'
                                : 'Este navegador não aceita avisos. Use o app ou o Google Chrome.'}
                        </p>
                    ) : permission === 'denied' ? (
                        <p className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
                            Os avisos estão bloqueados neste aparelho. Abra as configurações do celular (ou o cadeado ao lado do endereço do site), libere as notificações do CodControl e volte aqui.
                        </p>
                    ) : pushOn ? (
                        <>
                            <div className="mt-4 flex items-center gap-2 text-sm font-medium text-emerald-700"><CheckCircle2 className="h-4 w-4" /> Avisos ligados</div>
                            <div className="mt-4 divide-y divide-slate-100 rounded-lg border border-slate-200">
                                <label className="flex items-center justify-between gap-4 px-4 py-3">
                                    <span>
                                        <span className="block text-sm font-medium text-slate-800">Mensagens novas</span>
                                        <span className="block text-xs text-slate-500">Cada mensagem de cliente e quando alguém pedir uma pessoa.</span>
                                    </span>
                                    <Switch on={notifyMessages} disabled={busy} label="Mensagens novas" onChange={(v) => changePref('notifyMessages', v)} />
                                </label>
                                <label className="flex items-center justify-between gap-4 px-4 py-3">
                                    <span>
                                        <span className="block text-sm font-medium text-slate-800">Vendas</span>
                                        <span className="block text-xs text-slate-500">Cada pedido novo fechado pela IA.</span>
                                    </span>
                                    <Switch on={notifySales} disabled={busy} label="Vendas" onChange={(v) => changePref('notifySales', v)} />
                                </label>
                            </div>
                            <div className="mt-4 flex flex-wrap gap-2">
                                <button type="button" onClick={sendTest} disabled={busy} className={buttonClass.secondary}>
                                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Mandar aviso de teste
                                </button>
                                <button type="button" onClick={deactivate} disabled={busy} className={buttonClass.secondary}>
                                    <BellOff className="h-4 w-4" /> Desligar neste aparelho
                                </button>
                            </div>
                        </>
                    ) : (
                        <button type="button" onClick={activate} disabled={busy} className={cn(buttonClass.primary, 'mt-4')}>
                            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Bell className="h-4 w-4" />} Ligar avisos neste aparelho
                        </button>
                    )}
                </section>

                {/* Navegador */}
                {!inApp && (
                    <section className={cn(cardClass, 'p-5 lg:col-span-2')}>
                        <div className="flex items-start gap-3">
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-700"><MonitorSmartphone className="h-5 w-5" /></div>
                            <div className="flex-1">
                                <h2 className="text-base font-semibold text-slate-900">Instalar pelo navegador</h2>
                                <p className="mt-0.5 text-sm text-slate-500">Outra forma de ter o ícone no celular ou no computador, sem baixar arquivo.</p>
                            </div>
                        </div>
                        <div className="mt-4 grid gap-4 md:grid-cols-2">
                            <div className="rounded-lg border border-slate-200 p-4">
                                <p className="flex items-center gap-2 text-sm font-medium text-slate-800"><Smartphone className="h-4 w-4" /> Android e computador (Chrome)</p>
                                {installEvt ? (
                                    <button type="button" onClick={installNow} className={cn(buttonClass.primary, 'mt-3')}>
                                        <Download className="h-4 w-4" /> Instalar agora
                                    </button>
                                ) : (
                                    <p className="mt-2 text-sm text-slate-600">Abra o menu do Chrome (⋮) e toque em <b>Instalar app</b> ou <b>Adicionar à tela inicial</b>.</p>
                                )}
                            </div>
                            <div className="rounded-lg border border-slate-200 p-4">
                                <p className="flex items-center gap-2 text-sm font-medium text-slate-800"><Apple className="h-4 w-4" /> iPhone (Safari)</p>
                                <p className="mt-2 text-sm text-slate-600">Toque em <b>Compartilhar</b> (quadrado com seta) e depois em <b>Adicionar à Tela de Início</b>. Abra pelo ícone para ligar os avisos.</p>
                            </div>
                        </div>
                    </section>
                )}
            </div>
        </PageShell>
    )
}
