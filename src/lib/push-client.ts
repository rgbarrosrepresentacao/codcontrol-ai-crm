'use client';

/**
 * Avisos no celular, lado do aparelho: mantém o cadastro do aparelho em dia
 * com o servidor. O Android/Chrome troca a "inscrição" de tempos em tempos e
 * o servidor apaga as vencidas; sem recadastrar, os avisos param de chegar.
 */

/** Marca local: a pessoa desligou os avisos neste aparelho (não recadastrar sozinho). */
export const PUSH_OFF_KEY = 'cc-push-off';

export function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
    const padding = '='.repeat((4 - (base64.length % 4)) % 4);
    const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
    const out = new Uint8Array(new ArrayBuffer(raw.length));
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
}

export function pushSupported(): boolean {
    return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

/** Cria a inscrição deste aparelho (precisa da permissão já concedida). */
export async function subscribeDevice(reg: ServiceWorkerRegistration): Promise<PushSubscription> {
    const res = await fetch('/api/push/config', { cache: 'no-store' });
    if (!res.ok) throw new Error('sem chave');
    const { publicKey } = await res.json();
    return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) });
}

/** Manda a inscrição para o servidor. Sem preferências, o servidor mantém as que já tinha. */
export async function saveSubscriptionOnServer(sub: PushSubscription, prefs?: { notifyMessages?: boolean; notifySales?: boolean }) {
    const res = await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subscription: sub.toJSON(), ...prefs }),
    });
    if (!res.ok) throw new Error('falha ao salvar');
    return res.json() as Promise<{ notifyMessages: boolean; notifySales: boolean }>;
}

/**
 * Chamado sempre que o app abre (área logada): se os avisos estão permitidos e
 * a pessoa não desligou, garante que o servidor conhece este aparelho.
 */
export async function keepDeviceSubscribed(): Promise<void> {
    if (!pushSupported() || Notification.permission !== 'granted') return;
    if (localStorage.getItem(PUSH_OFF_KEY) === '1') return;
    const reg = await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) || (await subscribeDevice(reg));
    await saveSubscriptionOnServer(sub);
}
