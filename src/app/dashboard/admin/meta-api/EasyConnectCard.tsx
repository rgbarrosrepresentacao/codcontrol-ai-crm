'use client'

import { useEffect, useRef, useState } from 'react'
import { Loader2, Facebook, CheckCircle2, Smartphone } from 'lucide-react'
import { toast } from 'sonner'

export interface EasyConnectSettings { appId: string; configId: string; graphVersion: string }

interface SignupInfo { phone_number_id?: string; waba_id?: string; business_id?: string }

declare global {
    interface Window {
        FB?: {
            init: (o: Record<string, unknown>) => void
            login: (cb: (r: { authResponse?: { code?: string } | null }) => void, o: Record<string, unknown>) => void
        }
        fbAsyncInit?: () => void
    }
}

function loadSdk(s: EasyConnectSettings): Promise<void> {
    return new Promise(resolve => {
        if (window.FB) { resolve(); return }
        window.fbAsyncInit = () => {
            window.FB!.init({ appId: s.appId, autoLogAppEvents: true, xfbml: false, version: s.graphVersion })
            resolve()
        }
        if (!document.getElementById('facebook-jssdk')) {
            const js = document.createElement('script')
            js.id = 'facebook-jssdk'
            js.async = true
            js.defer = true
            js.crossOrigin = 'anonymous'
            js.src = 'https://connect.facebook.net/pt_BR/sdk.js'
            document.body.appendChild(js)
        }
    })
}

/**
 * "Conectar com o Facebook": a janela da Meta cria/escolhe a conta e o número do cliente.
 * Dois jeitos: número novo (só na API Oficial) ou o número que já está no app WhatsApp Business
 * (continua funcionando no celular e na IA ao mesmo tempo).
 */
export function EasyConnectCard({ settings, onConnected }: { settings: EasyConnectSettings; onConnected: () => void }) {
    const [busy, setBusy] = useState<null | 'novo' | 'app'>(null)
    const info = useRef<SignupInfo>({})
    const coexistence = useRef(false)

    useEffect(() => {
        loadSdk(settings)
        function onMessage(event: MessageEvent) {
            if (!event.origin.endsWith('facebook.com')) return
            try {
                const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data
                if (data?.type !== 'WA_EMBEDDED_SIGNUP') return
                if (data.event === 'FINISH' || data.event === 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING') {
                    info.current = { phone_number_id: data.data?.phone_number_id, waba_id: data.data?.waba_id, business_id: data.data?.business_id }
                } else if (data.event === 'CANCEL') {
                    toast.info('Conexão cancelada. Quando quiser, é só clicar de novo.')
                } else if (data.event === 'ERROR') {
                    toast.error('A Meta mostrou um erro na janela. Tente de novo.')
                }
            } catch { /* mensagem de outro tipo */ }
        }
        window.addEventListener('message', onMessage)
        return () => window.removeEventListener('message', onMessage)
    }, [settings])

    async function finish(code: string) {
        // A janela manda os ids por mensagem; às vezes chegam um instante depois do código.
        for (let i = 0; i < 20 && !info.current.waba_id; i++) await new Promise(r => setTimeout(r, 250))
        const res = await fetch('/api/whatsapp/meta/embedded-signup', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ code, ...info.current, coexistence: coexistence.current }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) { toast.error(data.error || 'Não consegui conectar. Tente de novo.'); return }
        toast.success(`Pronto! ${data.phone || 'Seu número'} está conectado na API Oficial.`)
        if (data.warning) toast.info(data.warning)
        onConnected()
    }

    async function connect(kind: 'novo' | 'app') {
        setBusy(kind)
        info.current = {}
        coexistence.current = kind === 'app'
        await loadSdk(settings)
        const extras: Record<string, unknown> = { setup: {} }
        if (kind === 'app') { extras.featureType = 'whatsapp_business_app_onboarding'; extras.sessionInfoVersion = '3' }
        window.FB!.login(response => {
            const code = response?.authResponse?.code
            if (!code) { setBusy(null); return }
            finish(code).finally(() => setBusy(null))
        }, { config_id: settings.configId, response_type: 'code', override_default_response_type: true, extras })
    }

    return (
        <div className="bg-white border border-emerald-200 rounded-xl p-6 space-y-4">
            <div>
                <h2 className="text-base font-semibold text-slate-900">Conectar em 1 clique</h2>
                <p className="text-sm text-slate-500 mt-1">
                    Entre com o seu Facebook, escolha a empresa e o número e confirme com o código que chega por SMS ou ligação.
                    Você não precisa criar aplicativo nem copiar código nenhum.
                </p>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
                <button type="button" disabled={!!busy} onClick={() => connect('app')}
                    className="text-left p-4 rounded-lg border border-slate-200 hover:border-emerald-500 hover:bg-emerald-50 transition disabled:opacity-60">
                    <span className="flex items-center gap-2 text-sm font-medium text-slate-800">
                        {busy === 'app' ? <Loader2 className="w-4 h-4 animate-spin text-emerald-600" /> : <Smartphone className="w-4 h-4 text-emerald-600" />}
                        Usar o número do meu WhatsApp Business
                    </span>
                    <span className="block text-xs text-slate-500 mt-1">O número continua no app do celular e a IA atende junto. Suas conversas e contatos vêm junto.</span>
                </button>
                <button type="button" disabled={!!busy} onClick={() => connect('novo')}
                    className="text-left p-4 rounded-lg border border-slate-200 hover:border-emerald-500 hover:bg-emerald-50 transition disabled:opacity-60">
                    <span className="flex items-center gap-2 text-sm font-medium text-slate-800">
                        {busy === 'novo' ? <Loader2 className="w-4 h-4 animate-spin text-emerald-600" /> : <Facebook className="w-4 h-4 text-emerald-600" />}
                        Usar um número novo
                    </span>
                    <span className="block text-xs text-slate-500 mt-1">Um número que não está em nenhum WhatsApp. Ele fica só na API Oficial, atendido pelo CodControl.</span>
                </button>
            </div>
            <p className="text-xs text-slate-500 flex items-start gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 mt-0.5 shrink-0" />
                A Meta dá 1.000 respostas grátis por mês em cada número. Passando disso, ou para mandar mensagem depois de 24 horas sem conversa, ela cobra por mensagem, no cartão que você cadastra no Gerenciador do WhatsApp.
            </p>
        </div>
    )
}
