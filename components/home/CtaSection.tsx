import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import { FadeUp } from '@/components/motion'

export function CtaSection() {
  return (
    <FadeUp className="closing-section">
      <div className="wrap closing-inner">
        <h2>Source your next batch with Boadel.</h2>
        <Link href="/request-quote" className="button button-light">
          Request a quotation <ArrowRight size={15} />
        </Link>
      </div>
    </FadeUp>
  )
}
