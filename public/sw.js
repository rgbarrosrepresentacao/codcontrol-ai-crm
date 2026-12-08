/* CodControl — service worker (v2): avisos no celular e página de "sem internet".
   Não guarda nada do CRM em cache: tudo vem sempre do servidor. */
const OFFLINE_HTML = '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sem internet</title><body style="font-family:system-ui,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0;background:#f8fafc;color:#0f172a;text-align:center;padding:24px"><div><div style="font-size:48px">📶</div><h1 style="font-size:20px">Sem internet</h1><p style="color:#64748b">Confira a conexão e tente de novo.</p><button onclick="location.reload()" style="background:#059669;color:#fff;border:0;border-radius:10px;padding:12px 20px;font-size:16px">Tentar de novo</button></div></body></html>';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.mode !== 'navigate' || req.method !== 'GET') return;
    event.respondWith(fetch(req).catch(() => new Response(OFFLINE_HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })));
});

self.addEventListener('push', (event) => {
    let data = {};
    try { data = event.data ? event.data.json() : {}; } catch { data = { title: 'CodControl', body: event.data ? event.data.text() : '' }; }
    const title = data.title || 'CodControl';
    event.waitUntil(self.registration.showNotification(title, {
        body: data.body || '',
        icon: '/icons/icon-192.png',
        badge: '/icons/badge-96.png',
        tag: data.tag || undefined,
        renotify: Boolean(data.tag),
        data: { url: data.url || '/dashboard' },
        vibrate: [120, 60, 120],
    }));
});

// O Android/Chrome trocou a inscrição deste aparelho: cadastra a nova no servidor
// na hora, sem esperar a pessoa abrir o app.
self.addEventListener('pushsubscriptionchange', (event) => {
    event.waitUntil((async () => {
        try {
            let sub = event.newSubscription;
            if (!sub) {
                const res = await fetch('/api/push/config', { credentials: 'include', cache: 'no-store' });
                if (!res.ok) return;
                const { publicKey } = await res.json();
                const pad = '='.repeat((4 - (publicKey.length % 4)) % 4);
                const raw = atob((publicKey + pad).replace(/-/g, '+').replace(/_/g, '/'));
                const key = Uint8Array.from(raw, (c) => c.charCodeAt(0));
                sub = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
            }
            await fetch('/api/push/subscribe', {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ subscription: sub.toJSON() }),
            });
        } catch { /* o app recadastra quando abrir */ }
    })());
});

self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const target = new URL((event.notification.data && event.notification.data.url) || '/dashboard', self.location.origin).href;
    event.waitUntil((async () => {
        const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        for (const c of all) {
            if (new URL(c.url).origin === self.location.origin) {
                await c.focus();
                if ('navigate' in c) { try { await c.navigate(target); } catch { /* ignora */ } }
                return;
            }
        }
        await self.clients.openWindow(target);
    })());
});
