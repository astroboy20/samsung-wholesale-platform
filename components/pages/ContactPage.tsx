import { PageTransition, FadeUp } from '@/components/motion'
import { Photo } from '@/components/ui/Photo'
import { QuoteForm } from '@/components/catalogue/QuoteForm'
import { media } from '@/lib/media'

export function ContactPage() {
  return (
    <PageTransition>
      <main className="inner-page wrap contact-page">
        <div className="contact-layout">
          <FadeUp className="contact-intro">
            <h1>Let&apos;s talk business.</h1>
            <div className="contact-image">
              <Photo
                src={media.contactSamsung}
                alt="Samsung Galaxy A54 5G"
                priority
                sizes="(max-width: 760px) 90vw, 42vw"
              />
            </div>
            <div className="contact-channels">
              <div><span>Stock enquiries</span><p>Models, quantities and availability.</p></div>
              <div><span>Account enquiries</span><p>Trade accounts and ongoing sourcing.</p></div>
              <div><span>General</span><p>Anything else — use the form.</p></div>
            </div>
          </FadeUp>

          <FadeUp delay={0.1} className="contact-form-panel">
            <h2>Send an enquiry</h2>
            <QuoteForm contactMode />
          </FadeUp>
        </div>
      </main>
    </PageTransition>
  )
}
