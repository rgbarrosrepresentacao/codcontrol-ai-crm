'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { keepDeviceSubscribed } from '@/lib/push-client';

/** Registra o service worker e, na área logada, mantém os avisos do aparelho em dia. */
export function PwaRegister() {
    const pathname = usePathname();
    const inDashboard = pathname?.startsWith('/dashboard') ?? false;

    useEffect(() => {
        if (!('serviceWorker' in navigator)) return;
        navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => { /* sem service worker o site segue funcionando */ });
    }, []);

    useEffect(() => {
        if (!inDashboard) return;
        keepDeviceSubscribed().catch(() => { /* tenta de novo na próxima abertura */ });
    }, [inDashboard]);

    return null;
}
