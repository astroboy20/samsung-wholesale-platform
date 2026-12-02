import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import { PageTransition, FadeUp } from '@/components/motion'
import { Photo } from '@/components/ui/Photo'
import { media } from '@/lib/media'

/**
 * About page component.
 *
 * When `contentOverride` is provided (HTML from the `settings` table),
 * it replaces the static built-in copy so admins can customise the page
 * without a code deploy.
 */
export function AboutPage({ contentOverride }: { contentOverride?: string }) {
  if (contentOverride) {
    return (
      <PageTransition>
        <main className="inner-page wrap about-page">
          <div
            className="rich-text-content"
            dangerouslySetInnerHTML={{ __html: contentOverride }}
          />
        </main>
      </PageTransition>
    )
  }

  return (
    <PageTransition>
      <main className="inner-page wrap about-page">
        <FadeUp className="page-intro">
          <h1>A focused source for<br />Samsung wholesale.</h1>
          <p>Boadel is built around pre-owned Samsung smartphones and the businesses that source them in bulk.</p>
        </FadeUp>

        <FadeUp className="about-split">
          <div className="about-photo about-photo-tall">
            <Photo src={media.products.s24Ultra} alt="Samsung Galaxy S24 Ultra" sizes="(max-width: 760px) 90vw, 48vw" />
          </div>
          <div className="about-copy">
            <h2>One category, built around trade needs.</h2>
            <p>We focus on pre-owned Samsung smartphone wholesale. The catalogue is organised by model, storage, condition grade and available quantity — buyers can ask about one model or mix devices in a single request.</p>
          </div>
        </FadeUp>

        <FadeUp className="about-split about-split-reverse">
          <div className="about-photo">
            <Photo src={media.editorial.inspection} alt="Device inspection" sizes="(max-width: 760px) 90vw, 48vw" />
          </div>
          <div className="about-copy" id="inspection">
            <h2>Condition made clear.</h2>
            <p>Stock carries a condition grade. The precise definitions and batch notes are confirmed for the stock being quoted — not assumed from a universal label.</p>
            <div className="about-grade-row">
              <span><b>A</b><strong>Grade A</strong></span>
              <span><b>B</b><strong>Grade B</strong></span>
            </div>
          </div>
        </FadeUp>

        <FadeUp className="about-split">
          <div className="about-photo">
            <Photo src={media.editorial.stock} alt="Device stock review" sizes="(max-width: 760px) 90vw, 48vw" />
          </div>
          <div className="about-copy">
            <h2>A stock list is the start of a conversation.</h2>
            <p>Models and quantities are a starting point. Sourcing details and current batch availability are confirmed through the buying conversation. The catalogue covers Galaxy S, A and Z models.</p>
          </div>
        </FadeUp>

        <FadeUp className="about-process">
          <div>
            <h2>Enquiry to fulfilment.</h2>
            <Link className="text-link" href="/wholesale-stock">Explore current stock <ArrowRight size={14} /></Link>
          </div>
          <ol>
            <li><b>01</b><span><strong>Browse</strong><small>Review the catalogue and identify the stock you need.</small></span></li>
            <li><b>02</b><span><strong>Enquire</strong><small>Send a single or multi-model request.</small></span></li>
            <li><b>03</b><span><strong>Confirm</strong><small>Review the quotation and agree order details.</small></span></li>
            <li><b>04</b><span><strong>Fulfil</strong><small>Confirm delivery with the operator.</small></span></li>
          </ol>
        </FadeUp>

        <FadeUp className="about-cta">
          <h2>Tell us what your business needs.</h2>
          <Link className="button" href="/request-quote">Request a quotation <ArrowRight size={14} /></Link>
        </FadeUp>
      </main>
    </PageTransition>
  )
}
