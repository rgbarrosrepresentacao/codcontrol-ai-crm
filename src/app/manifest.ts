import type { MetadataRoute } from 'next';

/** Deixa o CRM instalável no celular (e é a base do APK). */
export default function manifest(): MetadataRoute.Manifest {
    return {
        id: '/dashboard',
        name: 'CodControl AI CRM',
        short_name: 'CodControl',
        description: 'Suas conversas, pedidos e vendas do WhatsApp no celular.',
        lang: 'pt-BR',
        start_url: '/dashboard',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#f8fafc',
        theme_color: '#059669',
        categories: ['business', 'productivity'],
        icons: [
            { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
            { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [
            { name: 'Chat ao Vivo', url: '/dashboard/chat', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
            { name: 'Pedidos', url: '/dashboard/pedidos', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
        ],
    };
}
