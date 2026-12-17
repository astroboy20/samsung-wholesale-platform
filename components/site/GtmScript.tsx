'use client'

import Script from 'next/script'
import { useEffect, useState } from 'react'

/**
 * GtmScript — Client Component.
 *
 * Injects the GTM container script as soon as consent is granted.
 * Listens for the consent_update dataLayer event pushed by CookieBanner
 * so GTM loads immediately on the same page load where the user accepts,
 * without requiring a full page reload.
 *
 * Also reads the boadel_consent cookie on mount so returning visitors
 * who already consented get GTM on the first render.
 *
 * Requirements: 11.1
 */

function getCookie(name: string): string | null {
  if (typeof document === 'undefined') return null
  const match = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'))
  return match ? decodeURIComponent(match[1]) : null
}

export function GtmScript() {
  const containerId = process.env.NEXT_PUBLIC_GTM_CONTAINER_ID
  const [consented, setConsented] = useState(false)

  useEffect(() => {
    if (!containerId) return

    // Already consented on a previous visit
    if (getCookie('boadel_consent') === 'granted') {
      setConsented(true)
      return
    }

    // Listen for consent being granted on this page load
    // CookieBanner pushes { event: 'consent_update', consent_status: 'granted' }
    // to window.dataLayer — we intercept it via a dataLayer push proxy.
    const dl = ((window as unknown as Record<string, unknown>).dataLayer =
      ((window as unknown as Record<string, unknown>).dataLayer as unknown[]) ?? []) as unknown[]

    const originalPush = dl.push.bind(dl)
    dl.push = function (...args: unknown[]) {
      const result = originalPush(...args)
      for (const item of args) {
        if (
          item &&
          typeof item === 'object' &&
          (item as Record<string, unknown>).event === 'consent_update' &&
          (item as Record<string, unknown>).consent_status === 'granted'
        ) {
          setConsented(true)
        }
      }
      return result
    }

    return () => {
      // Restore original push on unmount
      dl.push = originalPush
    }
  }, [containerId])

  if (!containerId || !consented) return null

  const gtmSnippet = `(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','${containerId}');`

  return (
    <>
      <Script
        id="gtm-script"
        strategy="afterInteractive"
        dangerouslySetInnerHTML={{ __html: gtmSnippet }}
      />
      <noscript>
        <iframe
          src={`https://www.googletagmanager.com/ns.html?id=${containerId}`}
          height="0"
          width="0"
          style={{ display: 'none', visibility: 'hidden' }}
          title="Google Tag Manager"
        />
      </noscript>
    </>
  )
}
