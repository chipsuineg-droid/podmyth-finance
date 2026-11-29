import type { Metadata, Viewport } from 'next'
import { Inter } from 'next/font/google'
import './globals.css'
import { Sidebar } from '@/components/layout/Sidebar'
import { Toaster } from '@/components/ui/Toaster'

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
  weight: ['300', '400', '500', '600', '700', '800', '900'],
})

export const metadata: Metadata = {
  title: 'PodMyth Finance',
  description: 'Finance, Billing & Inventory Management - PodMyth Medical Apparel',
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={inter.variable}>
      <body>
        <div className="flex h-[100dvh] overflow-hidden bg-[#F5F5F7] print:h-auto print:overflow-visible">
          <Sidebar />
          <main className="flex-1 min-w-0 overflow-y-auto pt-[58px] lg:pt-0 lg:ml-[248px] pb-[env(safe-area-inset-bottom)] print:pt-0 print:ml-0 print:overflow-visible">
            <div className="min-h-full print:min-h-0">{children}</div>
          </main>
        </div>
        <Toaster />
      </body>
    </html>
  )
}
