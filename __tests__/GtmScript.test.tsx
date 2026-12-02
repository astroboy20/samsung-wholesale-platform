/**
 * Unit tests for GtmScript Server Component.
 * Requirements: 11.1
 *
 * GtmScript reads the `boadel_consent` cookie using next/headers and renders
 * the GTM <script> tag only when consent equals "granted".
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render } from '@testing-library/react'
import React from 'react'

// ── Mock next/headers ──────────────────────────────────────────────────────
// next/headers is a server-only module; we stub it so the component can be
// imported and tested in a jsdom environment.
vi.mock('next/headers', () => ({
  cookies: vi.fn(),
}))

import { cookies } from 'next/headers'

// ── Helpers ────────────────────────────────────────────────────────────────

/**
 * Build a minimal ReadonlyRequestCookies stub.
 * Returns a cookie jar that holds a single optional `boadel_consent` value.
 */
function makeCookieStore(consentValue?: string) {
  return {
    get: (name: string) =>
      name === 'boadel_consent' && consentValue !== undefined
        ? { name, value: consentValue }
        : undefined,
  }
}

/**
 * GtmScript is an async Server Component (returns a Promise<JSX.Element>).
 * React 19 supports `await`-ing components in tests; this helper resolves
 * the promise and returns a synchronous JSX element for rendering.
 */
async function renderGtmScript(): Promise<ReturnType<typeof render>> {
  // Dynamically re-import so each test gets a fresh module instance after
  // the `cookies` mock is reconfigured.
  const { GtmScript } = await import('../components/site/GtmScript')
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const element = await (GtmScript as any)()
  return render(element ?? <></>)
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe('GtmScript', () => {
  beforeEach(() => {
    // Reset module registry so dynamic imports are fresh each test
    vi.resetModules()
    // Provide a default GTM container ID for all tests
    process.env.NEXT_PUBLIC_GTM_CONTAINER_ID = 'GTM-TESTID'
  })

  it('renders the GTM <script> tag when boadel_consent is "granted"', async () => {
    // Arrange: consent cookie is "granted"
    vi.mocked(cookies).mockResolvedValue(makeCookieStore('granted') as never)

    // Act
    const { GtmScript } = await import('../components/site/GtmScript')
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const element = await (GtmScript as any)()
    const { container } = render(element ?? <></>)

    // Assert: GTM head script is present
    const script = container.querySelector('script#gtm-script')
    expect(script).not.toBeNull()
    // The snippet should reference the container ID
    expect(script?.innerHTML).toContain('GTM-TESTID')
  })

  it('renders nothing when no boadel_consent cookie is set', async () => {
    // Arrange: no consent cookie at all
    vi.mocked(cookies).mockResolvedValue(makeCookieStore() as never)

    // Act
    const { GtmScript } = await import('../components/site/GtmScript')
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const element = await (GtmScript as any)()
    const { container } = render(element ?? <></>)

    // Assert: no GTM script tag in the output
    const script = container.querySelector('script#gtm-script')
    expect(script).toBeNull()
    // The container itself should be essentially empty
    expect(container.firstChild).toBeNull()
  })

  it('renders nothing when boadel_consent is "denied"', async () => {
    // Arrange: consent explicitly declined
    vi.mocked(cookies).mockResolvedValue(makeCookieStore('denied') as never)

    // Act
    const { GtmScript } = await import('../components/site/GtmScript')
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const element = await (GtmScript as any)()
    const { container } = render(element ?? <></>)

    // Assert: no GTM script tag
    expect(container.querySelector('script#gtm-script')).toBeNull()
  })

  it('renders nothing when NEXT_PUBLIC_GTM_CONTAINER_ID is not set', async () => {
    // Arrange: consent granted but no container ID configured
    vi.mocked(cookies).mockResolvedValue(makeCookieStore('granted') as never)
    delete process.env.NEXT_PUBLIC_GTM_CONTAINER_ID

    // Act
    const { GtmScript } = await import('../components/site/GtmScript')
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const element = await (GtmScript as any)()
    const { container } = render(element ?? <></>)

    // Assert: no script rendered without a container ID
    expect(container.querySelector('script#gtm-script')).toBeNull()
  })
})
