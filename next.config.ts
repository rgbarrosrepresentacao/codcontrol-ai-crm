import type { NextConfig } from 'next'

// Páginas de venda dos clientes: tudo que chega pelo compramix.online vai para /p/... (o CRM nunca abre lá).
const PAGES_HOSTS = ['compramix.online', 'www.compramix.online']

const nextConfig: NextConfig = {
  async rewrites() {
    return {
      beforeFiles: PAGES_HOSTS.flatMap(host => [
        { source: '/', has: [{ type: 'host' as const, value: host }], destination: '/p/inicio' },
        { source: '/:path*', has: [{ type: 'host' as const, value: host }], destination: '/p/:path*' },
      ]),
      afterFiles: [],
      fallback: [],
    }
  },
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: '*.supabase.co' },
      { protocol: 'https', hostname: 'api.codcontrolpro.bond' },
    ],
  },
  async headers() {
    return [
      // O service worker precisa sempre da versão mais nova.
      { source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' }] },
      // Liga o APK ao site (abre sem a barra de endereço).
      { source: '/.well-known/assetlinks.json', headers: [{ key: 'Content-Type', value: 'application/json' }] },
      // O celular reconhece o arquivo como app para instalar.
      {
        source: '/downloads/:file*.apk',
        headers: [
          { key: 'Content-Type', value: 'application/vnd.android.package-archive' },
          { key: 'Content-Disposition', value: 'attachment' },
          { key: 'Cache-Control', value: 'no-cache' },
        ],
      },
    ]
  },
}

export default nextConfig
