import { SiteHeader } from '@/components/site/SiteHeader'
import { SiteFooter } from '@/components/site/SiteFooter'
import { ContactPage } from '@/components/pages/ContactPage'
import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Contact',
  description:
    'Get in touch with Boadel Mobile Wholesale for stock enquiries, trade accounts, or general questions.',
}

/**
 * Contact page route — Server Component shell.
 *
 * ContactPage is a Client Component (it owns the form state), so this
 * Server Component simply wraps it with the site chrome.
 *
 * Requirements: 5.2, 5.3
 */
export default function ContactRoute() {
  return (
    <div className="public-shell">
      <SiteHeader page="contact" />
      <ContactPage />
      <SiteFooter />
    </div>
  )
}
