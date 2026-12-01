'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ArrowRight, Check } from 'lucide-react'
import { phones } from '@/lib/phones'
import { ModelSelector } from './ModelSelector'
import { QuoteSummary } from './QuoteSummary'

type LineValue = { quantity: string; grade: string }

export function QuoteForm({
  initialModels     = [],
  initialQuantities = [],
  contactMode       = false,
}: {
  initialModels?:     string[]
  initialQuantities?: number[]
  contactMode?:       boolean
}) {
  const [sent, setSent] = useState(false)
  const [lines, setLines] = useState<Record<string, LineValue>>(() => {
    const entries: [string, LineValue][] = []
    initialModels.forEach((model, i) => {
      const match = phones.find(p => p.model === model)
      if (!match) return
      const qty = initialQuantities[i]
      entries.push([
        `${match.model}|${match.storage}`,
        { quantity: String(Number.isInteger(qty) && qty > 0 ? qty : 1), grade: 'Any grade' },
      ])
    })
    return Object.fromEntries(entries)
  })

  const updateLine = (key: string, value: LineValue | null) =>
    setLines(c => { const n = { ...c }; if (value) n[key] = value; else delete n[key]; return n })

  if (sent) return (
    <div className="form-success" role="status">
      <span><Check size={20} /></span>
      <h2>Enquiry sent.</h2>
      <p>We&apos;ll review your request and be in touch with availability and pricing.</p>
      <Link className="text-link" href="/wholesale-stock">Back to stock <ArrowRight size={14} /></Link>
    </div>
  )

  return (
    <form className={`quote-form ${contactMode ? 'contact-form' : ''}`} onSubmit={e => { e.preventDefault(); setSent(true) }}>

      {/* Contact fields */}
      <div className="form-grid">
        <label>Full name<input required name="name" autoComplete="name" placeholder="Your name" /></label>
        <label>Business name<input required name="business" autoComplete="organization" placeholder="Company name" /></label>
        <label>Work email<input required name="email" type="email" autoComplete="email" placeholder="you@company.com" /></label>
        <label>Phone<input name="phone" type="tel" autoComplete="tel" placeholder="Include country code" /></label>
        <label>
          Country
          <select required name="country" defaultValue="">
            <option value="" disabled>Select destination</option>
            <option>United Kingdom</option>
            <option>United States</option>
            <option>United Arab Emirates</option>
            <option>Other</option>
          </select>
        </label>
        {contactMode
          ? <label>Enquiry type
              <select required name="enquiry" defaultValue="">
                <option value="" disabled>Select an enquiry</option>
                <option>Wholesale stock</option>
                <option>Business account</option>
                <option>General enquiry</option>
              </select>
            </label>
          : <label>Delivery destination<input name="destination" placeholder="City or postcode" /></label>
        }
      </div>

      {/* Model picker */}
      {!contactMode && <ModelSelector lines={lines} updateLine={updateLine} />}

      {/* Contact message */}
      {contactMode && (
        <label className="contact-message-field">
          Message
          <textarea required name="message" rows={5} placeholder="Tell us a little about your enquiry" />
        </label>
      )}

      {/* Summary + notes */}
      {!contactMode && <QuoteSummary lines={lines} updateLine={updateLine} />}
      {!contactMode && (
        <label className="additional-requirements">
          Additional notes
          <textarea name="requirements" rows={3} placeholder="Anything else we should know" />
        </label>
      )}

      <button className="button" type="submit">Send enquiry <ArrowRight size={15} /></button>
    </form>
  )
}
