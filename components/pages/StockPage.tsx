import { PageTransition, FadeUp } from '@/components/motion'
import { ProductList } from '@/components/catalogue/ProductList'

export function StockPage({ initialSeries }: { initialSeries?: string }) {
  return (
    <PageTransition>
      <main className="inner-page wrap inventory-page">
        <FadeUp className="page-intro">
          <h1>Samsung stock,<br />ready to source.</h1>
          <p>Browse models and build a multi-model pricing request.</p>
        </FadeUp>
        <ProductList initialSeries={initialSeries || 'All series'} />
      </main>
    </PageTransition>
  )
}
