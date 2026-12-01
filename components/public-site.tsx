'use client'

import { SiteHeader } from '@/components/site/SiteHeader'
import { SiteFooter } from '@/components/site/SiteFooter'
import { HomePage }   from '@/components/pages/HomePage'
import { AboutPage }  from '@/components/pages/AboutPage'
import { ContactPage } from '@/components/pages/ContactPage'
import { QuotePage }  from '@/components/pages/QuotePage'
import { StockPage }  from '@/components/pages/StockPage'
import { BlogPage }   from '@/components/pages/BlogPage'
import { ArticlePage } from '@/components/pages/ArticlePage'

const seriesMap: Record<string, string> = {
  S: 'S Series', A: 'A Series', Z: 'Z Series', FE: 'FE Series',
}

export default function PublicSite({
  page,
  initialModels    = [],
  initialQuantities = [],
  articleSlug      = '',
  initialSeries    = '',
}: {
  page: string
  initialModels?:     string[]
  initialQuantities?: number[]
  articleSlug?:       string
  initialSeries?:     string
}) {
  const seriesFilter = seriesMap[initialSeries] ?? initialSeries

  const content = () => {
    switch (page) {
      case 'home':           return <HomePage />
      case 'about':          return <AboutPage />
      case 'contact':        return <ContactPage />
      case 'request-quote':  return <QuotePage initialModels={initialModels} initialQuantities={initialQuantities} />
      case 'wholesale-stock':return <StockPage initialSeries={seriesFilter || 'All series'} />
      case 'blog':           return <BlogPage />
      default:               return <ArticlePage slug={articleSlug} />
    }
  }

  return (
    <div className="public-shell">
      <SiteHeader page={page} />
      {content()}
      <SiteFooter />
    </div>
  )
}
