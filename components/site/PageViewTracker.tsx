'use client'

import { useEffect, useRef } from 'react'
import { usePathname } from 'next/navigation'

/** Push an event to the GTM data layer if it is present. */
function pushDataLayer(event: Record<string, unknown>) {
  if (typeof window !== 'undefined') {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ;((window as any).dataLayer = (window as any).dataLayer ?? []).push(event)
  }
}

/**
 * PageViewTracker — Client Component.
 * Pushes a `page_view` event to the GTM data layer on every client-side
 * navigation using Next.js App Router's `usePathname` hook.
 * Mount once in the root layout so virtual page views are always captured.
 * Requirements: 11.4
 */
export function PageViewTracker() {
  const pathname = usePathname()
  const previousPath = useRef<string | null>(null)

  useEffect(() => {
    // Skip the very first render — GTM's own page_view handles initial load
    if (previousPath.current === null) {
      previousPath.current = pathname
      return
    }

    if (previousPath.current === pathname) return

    previousPath.current = pathname

    pushDataLayer({
      event:     'page_view',
      page_path: pathname,
      page_url:  window.location.href,
      page_title: document.title,
    })
  }, [pathname])

  return null
}
