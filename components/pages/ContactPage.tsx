'use client'

import { useState } from 'react'
import { ArrowRight, Check, AlertCircle } from 'lucide-react'
import { PageTransition, FadeUp } from '@/components/motion'
import { Photo } from '@/components/ui/Photo'
import { media } from '@/lib/media'

/** Push an event to the GTM data layer if present. */
function pushDataLayer(event: Record<string, unknown>) {
  if (typeof window !== 'undefined') {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ;((window as any).dataLayer = (window as any).dataLayer ?? []).push(event)
  }
}

type FieldErrors = Partial<Record<string, string[]>>

/**
 * Contact page component with a real form that POSTs to /api/contact.
 *
 * Requirements: 5.2, 5.3
 */
export function ContactPage() {
  const [sent, setSent]               = useState(false)
  const [submitting, setSubmitting]   = useState(false)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [globalError, setGlobalError] = useState<string | null>(null)

  function fieldError(name: string): string | undefined {
    return fieldErrors[name]?.[0]
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setFieldErrors({})
    setGlobalError(null)
    setSubmitting(true)

    const fd = new FormData(e.currentTarget)

    const payload = {
      full_name:    fd.get('name') as string,
      email:        fd.get('email') as string,
      phone:        (fd.get('phone') as string) || undefined,
      enquiry_type: fd.get('enquiry_type') as string,
      message:      fd.get('message') as string,
    }

    try {
      const res  = await fetch('/api/contact', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify(payload),
      })
      const json = await res.json()

      if (!res.ok) {
        if (res.status === 422 && json.fields) {
          setFieldErrors(json.fields as FieldErrors)
        } else {
          setGlobalError(json.error ?? 'Something went wrong. Please try again.')
        }
        setSubmitting(false)
        return
      }

      // Fire GTM contact_form_submit event (Req 11.5)
      pushDataLayer({
        event:        'contact_form_submit',
        enquiry_type: payload.enquiry_type,
      })

      setSent(true)
    } catch {
      setGlobalError('Network error. Please check your connection and try again.')
    } finally {
      setSubmitting(false)
    }
  }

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

            {sent ? (
              <div className="form-success" role="status">
                <span><Check size={20} /></span>
                <h2>Message sent.</h2>
                <p>We&apos;ll be in touch shortly.</p>
              </div>
            ) : (
              <form className="quote-form contact-form" onSubmit={handleSubmit} noValidate>
                {globalError && (
                  <div className="form-error-banner" role="alert">
                    <AlertCircle size={16} />
                    <span>{globalError}</span>
                  </div>
                )}

                <div className="form-grid">
                  <label>
                    Full name
                    <input
                      required
                      name="name"
                      autoComplete="name"
                      placeholder="Your name"
                      aria-invalid={Boolean(fieldError('full_name'))}
                      aria-describedby={fieldError('full_name') ? 'err-contact-full_name' : undefined}
                    />
                    {fieldError('full_name') && (
                      <span id="err-contact-full_name" className="field-error">
                        {fieldError('full_name')}
                      </span>
                    )}
                  </label>

                  <label>
                    Email
                    <input
                      required
                      name="email"
                      type="email"
                      autoComplete="email"
                      placeholder="you@company.com"
                      aria-invalid={Boolean(fieldError('email'))}
                      aria-describedby={fieldError('email') ? 'err-contact-email' : undefined}
                    />
                    {fieldError('email') && (
                      <span id="err-contact-email" className="field-error">
                        {fieldError('email')}
                      </span>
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
                      aria-describedby={fieldError('phone') ? 'err-contact-phone' : undefined}
                    />
                    {fieldError('phone') && (
                      <span id="err-contact-phone" className="field-error">
                        {fieldError('phone')}
                      </span>
                    )}
                  </label>

                  <label>
                    Enquiry type
                    <select
                      required
                      name="enquiry_type"
                      defaultValue=""
                      aria-invalid={Boolean(fieldError('enquiry_type'))}
                      aria-describedby={fieldError('enquiry_type') ? 'err-contact-enquiry_type' : undefined}
                    >
                      <option value="" disabled>Select an enquiry</option>
                      <option>Wholesale stock</option>
                      <option>Business account</option>
                      <option>General enquiry</option>
                    </select>
                    {fieldError('enquiry_type') && (
                      <span id="err-contact-enquiry_type" className="field-error">
                        {fieldError('enquiry_type')}
                      </span>
                    )}
                  </label>
                </div>

                <label className="contact-message-field">
                  Message
                  <textarea
                    required
                    name="message"
                    rows={5}
                    placeholder="Tell us a little about your enquiry"
                    aria-invalid={Boolean(fieldError('message'))}
                    aria-describedby={fieldError('message') ? 'err-contact-message' : undefined}
                  />
                  {fieldError('message') && (
                    <span id="err-contact-message" className="field-error">
                      {fieldError('message')}
                    </span>
                  )}
                </label>

                <button className="button" type="submit" disabled={submitting}>
                  {submitting ? 'Sending…' : <>Send message <ArrowRight size={15} /></>}
                </button>
              </form>
            )}
          </FadeUp>
        </div>
      </main>
    </PageTransition>
  )
}
