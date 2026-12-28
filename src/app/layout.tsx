import type { Metadata, Viewport } from 'next'
import { Inter } from 'next/font/google'
import './globals.css'
import { Toaster } from 'sonner'
import Script from 'next/script'
import { FacebookPixel } from '@/components/FacebookPixel'
import { PwaRegister } from '@/components/PwaRegister'
import { AffiliateCapture } from '@/components/AffiliateCapture'

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' })

export const metadata: Metadata = {
  title: 'CodControl AI CRM — Automação de WhatsApp com IA',
  description: 'Plataforma SaaS para automação de WhatsApp com Inteligência Artificial. Conecte seu WhatsApp, configure sua IA e automatize o atendimento.',
  keywords: 'WhatsApp, IA, CRM, automação, chatbot, Evolution API',
  applicationName: 'CodControl',
  appleWebApp: { capable: true, title: 'CodControl', statusBarStyle: 'default' },
  icons: {
    icon: [{ url: '/icons/favicon-48.png', sizes: '48x48', type: 'image/png' }],
    apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180' }],
  },
}

export const viewport: Viewport = {
  themeColor: '#059669',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className="dark">
      <body className={`${inter.variable} font-sans antialiased`}>
        <FacebookPixel />
        <PwaRegister />
        <AffiliateCapture />
        {/* Google Tag (gtag.js) */}
        <Script
          src="https://www.googletagmanager.com/gtag/js?id=AW-17985947430"
          strategy="afterInteractive"
        />
        <Script id="google-ads-tag" strategy="afterInteractive">
          {`
            window.dataLayer = window.dataLayer || [];
            function gtag(){dataLayer.push(arguments);}
            gtag('js', new Date());
            gtag('config', 'AW-17985947430');
          `}
        </Script>

        {children}
        <Toaster richColors position="top-right" />
      </body>
    </html>
  )
}
