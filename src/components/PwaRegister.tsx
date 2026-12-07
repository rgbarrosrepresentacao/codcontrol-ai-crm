'use client';

import { useEffect } from 'react';

/** Registra o service worker (avisos no celular e instalação do app). */
export function PwaRegister() {
    useEffect(() => {
        if (!('serviceWorker' in navigator)) return;
        navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => { /* sem service worker o site segue funcionando */ });
    }, []);
    return null;
}
