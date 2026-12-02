'use client'

import { useEffect, useState } from 'react'

/** Push an event to the GTM data layer if it is present. */
function pushDataLayer(event: Record<string, unknown>) {
  if (typeof window !== 'undefined') {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ;((window as any).dataLayer = (window as any).dataLayer ?? []).push(event)
  }
}

/** Read a cookie value by name from document.cookie. */
function getCookie(name: string): string | null {
  if (typeof document === 'undefined') return null
  const match = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'))
  return match ? decodeURIComponent(match[1]) : null
}

/** Set a cookie with a given name, value and expiry in days. */
function setCookie(name: string, value: string, days: number) {
  const expires = new Date(Date.now() + days * 864e5).toUTCString()
  document.cookie = `${name}=${encodeURIComponent(value)}; expires=${expires}; path=/; SameSite=Lax`
}

/**
 * CookieBanner — shown on first visit when no `boadel_consent` cookie is set.
 * On "Accept" sets `boadel_consent=granted` (1-year expiry) and fires a
 * `consent_update` data layer event so GTM can enable analytics.
 * On "Decline" sets `boadel_consent=denied` and blocks analytics scripts.
 * Requirements: 5.5, 11.1
 */
export function CookieBanner() {
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    // Only show when no consent decision has been recorded yet
    const existing = getCookie('boadel_consent')
    if (!existing) {
      setVisible(true)
    }
  }, [])

  function handleAccept() {
    setCookie('boadel_consent', 'granted', 365)
    pushDataLayer({
      event:           'consent_update',
      consent_status:  'granted',
      analytics_storage: 'granted',
      ad_storage:        'granted',
    })
    setVisible(false)
  }

  function handleDecline() {
    setCookie('boadel_consent', 'denied', 365)
    pushDataLayer({
      event:           'consent_update',
      consent_status:  'denied',
      analytics_storage: 'denied',
      ad_storage:        'denied',
    })
    setVisible(false)
  }

  if (!visible) return null

  return (
    <div
      className="cookie-banner"
      role="region"
      aria-label="Cookie consent"
      aria-live="polite"
    >
      <p className="cookie-banner-text">
        We use cookies to understand how buyers use our site and to improve our service.
        Read our{' '}
        <a href="/privacy-policy" className="cookie-banner-link">
          privacy policy
        </a>
        .
      </p>
      <div className="cookie-banner-actions">
        <button
          type="button"
          className="button button-small"
          onClick={handleAccept}
        >
          Accept
        </button>
        <button
          type="button"
          className="button button-small button-ghost"
          onClick={handleDecline}
        >
          Decline
        </button>
      </div>
    </div>
  )
}
