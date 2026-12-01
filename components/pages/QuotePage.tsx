import { PageTransition, FadeUp } from '@/components/motion'
import { QuoteForm } from '@/components/catalogue/QuoteForm'

export function QuotePage({
  initialModels,
  initialQuantities,
}: {
  initialModels: string[]
  initialQuantities: number[]
}) {
  return (
    <PageTransition>
      <main className="inner-page wrap quote-page">
        <FadeUp className="page-intro">
          <h1>Request a wholesale quote.</h1>
          <p>Share your requirements across one or more models and we&apos;ll confirm availability and pricing.</p>
        </FadeUp>

        <div className="quote-layout">
          <FadeUp>
            <QuoteForm initialModels={initialModels} initialQuantities={initialQuantities} />
          </FadeUp>

          <FadeUp delay={0.1} className="form-aside">
            <strong>What happens next</strong>
            <ol>
              <li><b>01</b><span>We review the models and quantities in your request.</span></li>
              <li><b>02</b><span>Availability, condition and pricing are confirmed for the batch.</span></li>
              <li><b>03</b><span>You receive a quotation to review before deciding.</span></li>
              <li><b>04</b><span>If you proceed, fulfilment and delivery are confirmed.</span></li>
            </ol>
          </FadeUp>
        </div>
      </main>
    </PageTransition>
  )
}
