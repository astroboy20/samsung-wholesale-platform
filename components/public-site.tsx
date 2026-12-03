'use client'

import { SiteHeader } from '@/components/site/SiteHeader'
import { SiteFooter } from '@/components/site/SiteFooter'
import { HomePage }   from '@/components/pages/HomePage'
import { AboutPage }  from '@/components/pages/AboutPage'
import { ContactPage } from '@/components/pages/ContactPage'
import { QuotePage }  from '@/components/pages/QuotePage'
import { StockPage }  from '@/components/pages/StockPage'
import { BlogPage }   from '@/components/pages/BlogPage'
import { SelectionProvider } from '@/components/catalogue/SelectionContext'
import { BulkEnquiry }       from '@/components/catalogue/BulkEnquiry'
import type { Device, Article } from '@/lib/supabase/types'


const seriesMap: Record<string, string> = {
  S: 'S Series', A: 'A Series', Z: 'Z Series', FE: 'FE Series',
}

export default function PublicSite({
  page,
  initialModels    = [],
  initialQuantities = [],
  articleSlug      = '',
  initialSeries    = '',
  devices          = [],
  articles         = [],
  aboutContent,
}: {
  page: string
  initialModels?:     string[]
  initialQuantities?: number[]
  articleSlug?:       string
  initialSeries?:     string
  devices?:           Device[]
  articles?:          Article[]
  /** Optional admin-managed HTML override for the About page body. */
  aboutContent?:      string
}) {
  const seriesFilter = seriesMap[initialSeries] ?? initialSeries

  const content = () => {
    switch (page) {
      case 'home':           return <HomePage devices={devices} />
      case 'about':          return <AboutPage contentOverride={aboutContent} />
      case 'contact':        return <ContactPage />
      case 'request-quote':  return <QuotePage initialModels={initialModels} initialQuantities={initialQuantities} />
      case 'wholesale-stock':return <StockPage devices={devices} initialSeries={seriesFilter || 'All series'} />
      case 'blog':           return <BlogPage articles={articles} />
      default:               return null
    }
  }

  return (
    <SelectionProvider>
      <div className="public-shell">
        <SiteHeader page={page} />
        {content()}
        <SiteFooter />
        <BulkEnquiry />
      </div>
    </SelectionProvider>
  )
}
