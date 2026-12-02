import { PageTransition, FadeUp } from '@/components/motion'
import { ProductList } from '@/components/catalogue/ProductList'
import type { Device } from '@/lib/supabase/types'

interface StockPageProps {
  devices?: Device[]
  initialSeries?: string
}

export function StockPage({ devices = [], initialSeries = 'All series' }: StockPageProps) {
  return (
    <PageTransition>
      <main className="inner-page wrap inventory-page">
        <FadeUp className="page-intro">
          <h1>Samsung stock,<br />ready to source.</h1>
          <p>Browse models and build a multi-model pricing request.</p>
        </FadeUp>
        <ProductList devices={devices} initialSeries={initialSeries} />
      </main>
    </PageTransition>
  )
}
