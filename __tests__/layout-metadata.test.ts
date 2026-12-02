/**
 * Unit test for app/layout.tsx metadata export.
 * Requirements: 11.6
 *
 * Verifies that the Google Search Console ownership verification token
 * is correctly propagated from the GSC_VERIFICATION_TOKEN environment
 * variable into the Next.js metadata `verification.google` field.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

// ── Mock heavy Next.js modules used by the layout ─────────────────────────
// These aren't needed for checking metadata; mocking them prevents import
// errors in the jsdom environment.

vi.mock('next/font/google', () => ({
  Geist: () => ({ variable: '--font-geist-sans', className: 'geist', subsets: ['latin'] }),
  Geist_Mono: () => ({ variable: '--font-geist-mono', className: 'geist-mono', subsets: ['latin'] }),
}))

vi.mock('@vercel/analytics/next', () => ({
  Analytics: () => null,
}))

vi.mock('@/components/site/CookieBanner', () => ({
  CookieBanner: () => null,
}))

vi.mock('@/components/site/GtmScript', () => ({
  GtmScript: () => null,
}))

vi.mock('@/components/site/PageViewTracker', () => ({
  PageViewTracker: () => null,
}))

vi.mock('@/components/ui/sonner', () => ({
  Toaster: () => null,
}))

vi.mock('./app/globals.css', () => ({}))

// ── Tests ──────────────────────────────────────────────────────────────────

describe('app/layout.tsx — metadata export', () => {
  const originalToken = process.env.GSC_VERIFICATION_TOKEN

  beforeEach(() => {
    // Reset module cache so each test gets a fresh import with its own env
    vi.resetModules()
  })

  afterEach(() => {
    // Restore original env value
    if (originalToken !== undefined) {
      process.env.GSC_VERIFICATION_TOKEN = originalToken
    } else {
      delete process.env.GSC_VERIFICATION_TOKEN
    }
  })

  it('sets verification.google to the GSC_VERIFICATION_TOKEN env value', async () => {
    // Arrange
    process.env.GSC_VERIFICATION_TOKEN = 'abc123verifytoken'

    // Act — import the metadata export (not the default component)
    const { metadata } = await import('../app/layout')

    // Assert
    expect(metadata.verification).toBeDefined()
    expect(metadata.verification?.google).toBe('abc123verifytoken')
  })

  it('sets verification.google to undefined when GSC_VERIFICATION_TOKEN is not set', async () => {
    // Arrange: variable absent
    delete process.env.GSC_VERIFICATION_TOKEN

    // Act
    const { metadata } = await import('../app/layout')

    // Assert: undefined is acceptable — Next.js silently omits the tag
    expect(metadata.verification?.google).toBeUndefined()
  })

  it('reflects a different token value when the env variable changes', async () => {
    // Arrange
    process.env.GSC_VERIFICATION_TOKEN = 'different-token-xyz'

    // Act
    const { metadata } = await import('../app/layout')

    // Assert
    expect(metadata.verification?.google).toBe('different-token-xyz')
  })

  it('includes the expected site title and description in metadata', async () => {
    // Sanity-check that the rest of the metadata export is intact
    process.env.GSC_VERIFICATION_TOKEN = 'any-token'
    const { metadata } = await import('../app/layout')

    expect(metadata.applicationName).toBe('Boadel Mobile Wholesale')
    expect(typeof metadata.description).toBe('string')
    expect((metadata.description as string).length).toBeGreaterThan(0)
  })
})
