import { Analytics } from '@vercel/analytics/next'
import { Geist, Geist_Mono } from 'next/font/google'
import type { Metadata, Viewport } from 'next'
import { CookieBanner } from '@/components/site/CookieBanner'
import { GtmScript } from '@/components/site/GtmScript'
import { PageViewTracker } from '@/components/site/PageViewTracker'
import { Toaster } from '@/components/ui/sonner'
import './globals.css'

const geist = Geist({ subsets: ['latin'], variable: '--font-geist-sans', display: 'swap' })
const geistMono = Geist_Mono({ subsets: ['latin'], variable: '--font-geist-mono', display: 'swap' })

export const metadata: Metadata = {
  title: {
    default: 'Boadel Mobile Wholesale — Pre-owned Samsung, supplied in bulk',
    template: '%s | Boadel Mobile Wholesale',
  },
  description: 'A specialist wholesale source for pre-owned Samsung smartphones. Explore current stock and request a bulk quotation for your business.',
  applicationName: 'Boadel Mobile Wholesale',
  generator: 'Next.js',
  verification: {
    google: process.env.GSC_VERIFICATION_TOKEN,
  },
  icons: {
    icon: [
      { url: '/favicon-32x32.png', sizes: '32x32', type: 'image/png' },
      { url: '/favicon-16x16.png', sizes: '16x16', type: 'image/png' },
      { url: '/favicon.ico' },
    ],
    apple: { url: '/apple-touch-icon.png', sizes: '180x180' },
    other: [
      { rel: 'manifest', url: '/site.webmanifest' },
    ],
  },
}


export const viewport: Viewport = {
  colorScheme: 'light',
  themeColor: '#ffffff',
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en">
      <head>
        <GtmScript />
      </head>
      <body className={`${geist.variable} ${geistMono.variable} antialiased`}>
        {children}
        <Toaster position="top-right" richColors />
        <CookieBanner />
        <PageViewTracker />
        {process.env.NODE_ENV === 'production' && <Analytics />}
      </body>
    </html>
  )
}
