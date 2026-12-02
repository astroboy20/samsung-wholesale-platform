'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ArrowRight, Check, AlertCircle } from 'lucide-react'
import { phones } from '@/lib/phones'
import { ModelSelector } from './ModelSelector'
import { QuoteSummary } from './QuoteSummary'

type LineValue = { quantity: string; grade: string }

/** Field-level errors returned by the API (or client-side pre-validation). */
type FieldErrors = Partial<Record<string, string[]>>

/** Push an event to the GTM data layer if it is present. */
function pushDataLayer(event: Record<string, unknown>) {
  if (typeof window !== 'undefined') {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ;((window as any).dataLayer = (window as any).dataLayer ?? []).push(event)
  }
}

export function QuoteForm({
  initialModels     = [],
  initialQuantities = [],
  contactMode       = false,
}: {
  initialModels?:     string[]
  initialQuantities?: number[]
  contactMode?:       boolean
}) {
  const [sent, setSent]             = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [globalError, setGlobalError] = useState<string | null>(null)
  const [enquiryRef, setEnquiryRef] = useState<string | null>(null)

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

  // Success screen
  if (sent) return (
    <div className="form-success" role="status">
      <span><Check size={20} /></span>
      <h2>Enquiry sent.</h2>
      {enquiryRef && (
        <p className="enquiry-ref">Reference: <strong>{enquiryRef}</strong></p>
      )}
      <p>We&apos;ll review your request and be in touch with availability and pricing.</p>
      <Link className="text-link" href="/wholesale-stock">Back to stock <ArrowRight size={14} /></Link>
    </div>
  )

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setFieldErrors({})
    setGlobalError(null)
    setSubmitting(true)

    const form = e.currentTarget
    const fd   = new FormData(form)

    // Build device lines from the lines state (non-contact mode)
    const deviceLines = Object.entries(lines).map(([key, item]) => {
      const [model, storage] = key.split('|')
      return {
        model,
        storage,
        quantity:         parseInt(item.quantity, 10) || 1,
        grade_preference: item.grade,
      }
    })

    const payload = {
      full_name:            fd.get('name') as string,
      business_name:        fd.get('business') as string,
      email:                fd.get('email') as string,
      phone:                (fd.get('phone') as string) || undefined,
      country:              fd.get('country') as string,
      delivery_destination: (fd.get('destination') as string) || undefined,
      device_lines:         contactMode ? [] : deviceLines,
      notes:                (fd.get('requirements') as string) || undefined,
      source_url:           window.location.href,
    }

    try {
      const res = await fetch('/api/enquiries', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify(payload),
      })

      const json = await res.json()

      if (!res.ok) {
        if (res.status === 422 && json.fields) {
          // Field-level validation errors from the API
          setFieldErrors(json.fields as FieldErrors)
        } else {
          setGlobalError(json.error ?? 'Something went wrong. Please try again.')
        }
        setSubmitting(false)
        return
      }

      // Success — fire GTM generate_lead event (Req 11.2)
      pushDataLayer({
        event:          'generate_lead',
        enquiry_ref:    json.reference,
        country:        payload.country,
        device_count:   deviceLines.length,
        total_units:    deviceLines.reduce((t, l) => t + l.quantity, 0),
      })

      setEnquiryRef(json.reference as string)
      setSent(true)
    } catch {
      setGlobalError('Network error. Please check your connection and try again.')
    } finally {
      setSubmitting(false)
    }
  }

  /** Helper: return the first error message for a field, or undefined. */
  function fieldError(name: string): string | undefined {
    return fieldErrors[name]?.[0]
  }

  return (
    <form
      className={`quote-form ${contactMode ? 'contact-form' : ''}`}
      onSubmit={handleSubmit}
      noValidate
    >
      {/* Global error banner */}
      {globalError && (
        <div className="form-error-banner" role="alert">
          <AlertCircle size={16} />
          <span>{globalError}</span>
        </div>
      )}

      {/* Contact fields */}
      <div className="form-grid">
        <label>
          Full name
          <input
            required
            name="name"
            autoComplete="name"
            placeholder="Your name"
            aria-invalid={Boolean(fieldError('full_name'))}
            aria-describedby={fieldError('full_name') ? 'err-full_name' : undefined}
          />
          {fieldError('full_name') && (
            <span id="err-full_name" className="field-error">{fieldError('full_name')}</span>
          )}
        </label>

        <label>
          Business name
          <input
            required
            name="business"
            autoComplete="organization"
            placeholder="Company name"
            aria-invalid={Boolean(fieldError('business_name'))}
            aria-describedby={fieldError('business_name') ? 'err-business_name' : undefined}
          />
          {fieldError('business_name') && (
            <span id="err-business_name" className="field-error">{fieldError('business_name')}</span>
          )}
        </label>

        <label>
          Work email
          <input
            required
            name="email"
            type="email"
            autoComplete="email"
            placeholder="you@company.com"
            aria-invalid={Boolean(fieldError('email'))}
            aria-describedby={fieldError('email') ? 'err-email' : undefined}
          />
          {fieldError('email') && (
            <span id="err-email" className="field-error">{fieldError('email')}</span>
          )}
        </label>

        <label>
          Phone
          <input
            name="phone"
            type="tel"
            autoComplete="tel"
            placeholder="Include country code"
            aria-invalid={Boolean(fieldError('phone'))}
            aria-describedby={fieldError('phone') ? 'err-phone' : undefined}
          />
          {fieldError('phone') && (
            <span id="err-phone" className="field-error">{fieldError('phone')}</span>
          )}
        </label>

        <label>
          Country
          <select
            required
            name="country"
            defaultValue=""
            aria-invalid={Boolean(fieldError('country'))}
            aria-describedby={fieldError('country') ? 'err-country' : undefined}
          >
            <option value="" disabled>Select destination</option>
            <option>United Kingdom</option>
            <option>United States</option>
            <option>United Arab Emirates</option>
            <option>Other</option>
          </select>
          {fieldError('country') && (
            <span id="err-country" className="field-error">{fieldError('country')}</span>
          )}
        </label>

        {contactMode
          ? (
            <label>
              Enquiry type
              <select required name="enquiry" defaultValue="">
                <option value="" disabled>Select an enquiry</option>
                <option>Wholesale stock</option>
                <option>Business account</option>
                <option>General enquiry</option>
              </select>
            </label>
          )
          : (
            <label>
              Delivery destination
              <input name="destination" placeholder="City or postcode" />
            </label>
          )
        }
      </div>

      {/* Model picker */}
      {!contactMode && <ModelSelector lines={lines} updateLine={updateLine} />}

      {/* Device lines validation error */}
      {!contactMode && fieldError('device_lines') && (
        <span className="field-error" role="alert">{fieldError('device_lines')}</span>
      )}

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

      <button className="button" type="submit" disabled={submitting}>
        {submitting ? 'Sending…' : <>Send enquiry <ArrowRight size={15} /></>}
      </button>
    </form>
  )
}
