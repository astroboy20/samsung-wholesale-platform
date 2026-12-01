import { ChevronDown } from 'lucide-react'
import { FadeUp } from '@/components/motion'

const faq: [string, string][] = [
  ['Do you supply Samsung phones in bulk?',       'Yes. Boadel handles pre-owned Samsung wholesale for businesses. Current models and quantities are in the stock catalogue.'],
  ['Can I request multiple models in one quote?', 'Yes. Include several models and quantities in one request and we confirm batch details and pricing together.'],
  ['How are device conditions graded?',           'Listings carry a condition grade. The specific definitions and batch-level details are confirmed in the quotation.'],
  ['How is availability confirmed?',              'Catalogue quantities are indicative. Availability is reconfirmed as part of a quotation before any order is agreed.'],
  ['Can international buyers enquire?',           'Yes. Destination, fulfilment options and applicable terms are confirmed per request.'],
  ['How do wholesale quotations work?',           'Share your requirements. A quotation confirms availability and pricing. No payment is taken by submitting an enquiry.'],
]

export function FaqSection() {
  return (
    <FadeUp className="faq-section">
      <div className="wrap faq-layout">
        <h2>Common questions</h2>
        <div className="faq-list">
          {faq.map(([q, a]) => (
            <details key={q}>
              <summary>{q}<ChevronDown size={15} /></summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </div>
    </FadeUp>
  )
}
