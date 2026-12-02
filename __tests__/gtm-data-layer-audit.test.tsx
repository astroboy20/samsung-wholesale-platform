/**
 * GTM Data Layer Audit Tests
 * Requirements: 11.2–11.5
 *
 * Verifies that every required GTM data layer push fires at the right moment:
 *   - page_view     → PageViewTracker on client-side navigation
 *   - view_item     → ProductCard when it enters the viewport
 *   - begin_checkout → BulkEnquiry "Continue to quote" button
 *   - generate_lead → QuoteForm on successful enquiry submission
 *   - contact_form_submit → ContactPage on successful contact submission
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react'
import React from 'react'
import type { Device } from '@/lib/supabase/types'

// ── Global dataLayer helper ────────────────────────────────────────────────

function getDataLayer(): Record<string, unknown>[] {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return ((window as any).dataLayer ??= [])
}

function clearDataLayer() {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ;(window as any).dataLayer = []
}

function lastEvent(): Record<string, unknown> | undefined {
  const dl = getDataLayer()
  return dl[dl.length - 1]
}

// ── Mock heavy/server-only dependencies ───────────────────────────────────

// next/navigation — used by PageViewTracker
vi.mock('next/navigation', () => ({
  usePathname: vi.fn(() => '/'),
}))

// framer-motion — ProductCard uses `motion.article` and imports `fadeUp` from framer-motion
// Provide a stub article that forwards its ref and renders children
vi.mock('framer-motion', () => ({
  motion: {
    article: React.forwardRef(
      (
        { children, variants: _v, whileHover: _wh, transition: _tr, ...props }: React.HTMLAttributes<HTMLElement> & Record<string, unknown>,
        ref: React.Ref<HTMLElement>,
      ) => <article ref={ref} {...props}>{children}</article>,
    ),
    div: React.forwardRef(
      (
        { children, ...props }: React.HTMLAttributes<HTMLDivElement> & Record<string, unknown>,
        ref: React.Ref<HTMLDivElement>,
      ) => <div ref={ref} {...props}>{children}</div>,
    ),
  },
  // ProductCard imports `fadeUp` from @/components/motion (which re-exports from lib/motion-variants)
  // but framer-motion itself doesn't export fadeUp — no stub needed here.
}))

// next/image — Photo component uses it; stub with a plain <img>
vi.mock('next/image', () => ({
  default: (props: React.ImgHTMLAttributes<HTMLImageElement>) => (
    // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
    <img {...props} />
  ),
}))

// next/link — just render an <a>
vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: { href: string; children: React.ReactNode } & React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...rest}>{children}</a>
  ),
}))

// next/router (used by BulkEnquiry via useRouter)
const mockPush = vi.fn()
vi.mock('next/navigation', () => ({
  usePathname: vi.fn(() => '/'),
  useRouter: vi.fn(() => ({ push: mockPush })),
}))

// lib/phones (used by QuoteForm)
vi.mock('@/lib/phones', () => ({
  phones: [
    { model: 'Galaxy S24', storage: '256GB', series: 'S24', grade: 'A', price: 450000 },
  ],
}))

// lib/media (used by ContactPage)
vi.mock('@/lib/media', () => ({
  media: { contactSamsung: '/placeholder.jpg' },
}))

// components/motion (used by ContactPage)
vi.mock('@/components/motion', () => ({
  PageTransition: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  FadeUp: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  fadeUp: { hidden: { opacity: 0, y: 24 }, show: { opacity: 1, y: 0 } },
  fadeIn: { hidden: { opacity: 0 }, show: { opacity: 1 } },
  slideRight: { hidden: { opacity: 0, x: 28 }, show: { opacity: 1, x: 0 } },
  stagger: () => ({ hidden: {}, show: {} }),
  ease: [0.22, 1, 0.36, 1],
}))

// components/ui/Photo (used by ContactPage)
vi.mock('@/components/ui/Photo', () => ({
  Photo: (props: React.ImgHTMLAttributes<HTMLImageElement>) => (
    // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
    <img {...props} />
  ),
}))

// components/catalogue/ModelSelector
vi.mock('@/components/catalogue/ModelSelector', () => ({
  ModelSelector: () => <div data-testid="model-selector" />,
}))

// components/catalogue/QuoteSummary
vi.mock('@/components/catalogue/QuoteSummary', () => ({
  QuoteSummary: () => <div data-testid="quote-summary" />,
}))

// ── Shared test fixture ────────────────────────────────────────────────────

const mockDevice: Device = {
  id: 'device-001',
  model: 'Galaxy S24',
  storage_capacity: '256GB',
  series: 'S24',
  grade: 'A',
  batch_id: null,
  quantity_available: 10,
  quantity_reserved: 0,
  price_ngn: 450000,
  image_urls: [],
  video_url: null,
  status: 'Active',
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
}

// ── 1. PageViewTracker: page_view ─────────────────────────────────────────

describe('PageViewTracker — page_view event', () => {
  beforeEach(() => {
    clearDataLayer()
    vi.resetModules()
  })

  it('does NOT push page_view on the initial render (first mount)', async () => {
    const { usePathname } = await import('next/navigation')
    vi.mocked(usePathname).mockReturnValue('/')

    const { PageViewTracker } = await import('../components/site/PageViewTracker')
    render(<PageViewTracker />)

    const pageViews = getDataLayer().filter(e => e.event === 'page_view')
    expect(pageViews).toHaveLength(0)
  })

  it('pushes page_view when the pathname changes', async () => {
    const { usePathname } = await import('next/navigation')
    vi.mocked(usePathname).mockReturnValue('/')

    const { PageViewTracker } = await import('../components/site/PageViewTracker')
    const { rerender } = render(<PageViewTracker />)

    // Navigate to a new path
    vi.mocked(usePathname).mockReturnValue('/wholesale-stock')
    rerender(<PageViewTracker />)

    const pageViews = getDataLayer().filter(e => e.event === 'page_view')
    expect(pageViews).toHaveLength(1)
    expect(pageViews[0]).toMatchObject({
      event:     'page_view',
      page_path: '/wholesale-stock',
    })
  })

  it('does NOT push duplicate page_view when pathname is unchanged', async () => {
    const { usePathname } = await import('next/navigation')
    vi.mocked(usePathname).mockReturnValue('/blog')

    const { PageViewTracker } = await import('../components/site/PageViewTracker')
    const { rerender } = render(<PageViewTracker />)

    // "Re-render" with same path (no actual navigation)
    rerender(<PageViewTracker />)
    rerender(<PageViewTracker />)

    const pageViews = getDataLayer().filter(e => e.event === 'page_view')
    expect(pageViews).toHaveLength(0)
  })
})

// ── 2. ProductCard: view_item ─────────────────────────────────────────────

describe('ProductCard — view_item event', () => {
  let observerInstances: IntersectionObserver[] = []
  let observerCallbacks: Map<Element, IntersectionObserverCallback> = new Map()

  beforeEach(() => {
    clearDataLayer()
    observerInstances = []
    observerCallbacks = new Map()

    // Stub IntersectionObserver so we can trigger it manually
    vi.stubGlobal(
      'IntersectionObserver',
      class MockIntersectionObserver {
        private el: Element | null = null
        private callback: IntersectionObserverCallback

        constructor(callback: IntersectionObserverCallback) {
          this.callback = callback
          observerInstances.push(this as unknown as IntersectionObserver)
        }

        observe(el: Element) {
          this.el = el
          observerCallbacks.set(el, this.callback)
        }

        disconnect() {
          if (this.el) observerCallbacks.delete(this.el)
        }

        unobserve() {}
      },
    )
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('pushes view_item when the card enters the viewport', async () => {
    const { ProductCard } = await import('../components/catalogue/ProductCard')
    const { container } = render(<ProductCard device={mockDevice} />)

    const article = container.querySelector('article')
    expect(article).not.toBeNull()

    // Simulate the card becoming visible
    const cb = observerCallbacks.get(article!)
    expect(cb).toBeDefined()

    act(() => {
      cb!(
        [{ isIntersecting: true, target: article! } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      )
    })

    const viewItems = getDataLayer().filter(e => e.event === 'view_item')
    expect(viewItems).toHaveLength(1)
    expect(viewItems[0]).toMatchObject({
      event:     'view_item',
      item_id:   mockDevice.id,
      item_name: mockDevice.model,
      price:     mockDevice.price_ngn,
      currency:  'NGN',
    })
  })

  it('does NOT push view_item when the card is not intersecting', async () => {
    const { ProductCard } = await import('../components/catalogue/ProductCard')
    const { container } = render(<ProductCard device={mockDevice} />)

    const article = container.querySelector('article')!
    const cb = observerCallbacks.get(article)!

    act(() => {
      cb(
        [{ isIntersecting: false, target: article } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      )
    })

    expect(getDataLayer().filter(e => e.event === 'view_item')).toHaveLength(0)
  })

  it('only pushes view_item once even if the observer fires multiple times', async () => {
    const { ProductCard } = await import('../components/catalogue/ProductCard')
    const { container } = render(<ProductCard device={mockDevice} />)

    const article = container.querySelector('article')!
    const cb = observerCallbacks.get(article)!

    // Fire twice
    act(() => {
      cb([{ isIntersecting: true, target: article } as IntersectionObserverEntry], {} as IntersectionObserver)
      cb([{ isIntersecting: true, target: article } as IntersectionObserverEntry], {} as IntersectionObserver)
    })

    expect(getDataLayer().filter(e => e.event === 'view_item')).toHaveLength(1)
  })
})

// ── 3. BulkEnquiry: begin_checkout ────────────────────────────────────────

describe('BulkEnquiry — begin_checkout event', () => {
  beforeEach(() => {
    clearDataLayer()
    mockPush.mockClear()
  })

  it('pushes begin_checkout when "Continue to quote" is clicked with selected items', async () => {
    const { BulkEnquiry } = await import('../components/catalogue/BulkEnquiry')

    const key = `${mockDevice.model}|${mockDevice.storage_capacity}`
    render(
      <BulkEnquiry
        devices={[mockDevice]}
        selected={{ [key]: 5 }}
        onSet={vi.fn()}
      />,
    )

    const btn = screen.getByRole('button', { name: /continue to quote/i })
    fireEvent.click(btn)

    const events = getDataLayer().filter(e => e.event === 'begin_checkout')
    expect(events).toHaveLength(1)

    const ev = events[0] as { event: string; items: { item_name: string; quantity: number; currency: string }[] }
    expect(ev.event).toBe('begin_checkout')
    expect(ev.items).toHaveLength(1)
    expect(ev.items[0]).toMatchObject({
      item_name: mockDevice.model,
      quantity:  5,
      currency:  'NGN',
    })
  })

  it('does NOT push begin_checkout when no items are selected', async () => {
    const { BulkEnquiry } = await import('../components/catalogue/BulkEnquiry')

    // scrollIntoView is not available in jsdom
    document.getElementById = vi.fn().mockReturnValue({
      scrollIntoView: vi.fn(),
    })

    render(
      <BulkEnquiry
        devices={[mockDevice]}
        selected={{}}
        onSet={vi.fn()}
      />,
    )

    const btn = screen.getByRole('button', { name: /continue to quote/i })
    fireEvent.click(btn)

    expect(getDataLayer().filter(e => e.event === 'begin_checkout')).toHaveLength(0)
  })
})

// ── 4. QuoteForm: generate_lead ───────────────────────────────────────────

describe('QuoteForm — generate_lead event', () => {
  beforeEach(() => {
    clearDataLayer()
  })

  it('pushes generate_lead after a successful enquiry submission', async () => {
    // Arrange: mock a successful API response
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok:   true,
        json: async () => ({ reference: 'ENQ-20241201-ABCD' }),
      }),
    )

    const { QuoteForm } = await import('../components/catalogue/QuoteForm')
    render(<QuoteForm />)

    // Fill out minimum required fields
    fireEvent.change(screen.getByPlaceholderText('Your name'), { target: { value: 'John Buyer' } })
    fireEvent.change(screen.getByPlaceholderText('Company name'), { target: { value: 'Acme Ltd' } })
    fireEvent.change(screen.getByPlaceholderText('you@company.com'), { target: { value: 'john@acme.com' } })
    fireEvent.change(screen.getByRole('combobox', { name: /country/i }), { target: { value: 'United Kingdom' } })

    fireEvent.click(screen.getByRole('button', { name: /send enquiry/i }))

    await waitFor(() => {
      const events = getDataLayer().filter(e => e.event === 'generate_lead')
      expect(events).toHaveLength(1)
      expect(events[0]).toMatchObject({
        event:       'generate_lead',
        enquiry_ref: 'ENQ-20241201-ABCD',
        country:     'United Kingdom',
      })
    })

    vi.unstubAllGlobals()
  })

  it('does NOT push generate_lead when the API returns an error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok:     false,
        status: 500,
        json:   async () => ({ error: 'Internal server error' }),
      }),
    )

    const { QuoteForm } = await import('../components/catalogue/QuoteForm')
    render(<QuoteForm />)

    fireEvent.change(screen.getByPlaceholderText('Your name'), { target: { value: 'John Buyer' } })
    fireEvent.change(screen.getByPlaceholderText('Company name'), { target: { value: 'Acme Ltd' } })
    fireEvent.change(screen.getByPlaceholderText('you@company.com'), { target: { value: 'john@acme.com' } })
    fireEvent.change(screen.getByRole('combobox', { name: /country/i }), { target: { value: 'United Kingdom' } })

    fireEvent.click(screen.getByRole('button', { name: /send enquiry/i }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })

    expect(getDataLayer().filter(e => e.event === 'generate_lead')).toHaveLength(0)

    vi.unstubAllGlobals()
  })
})

// ── 5. ContactPage: contact_form_submit ───────────────────────────────────

describe('ContactPage — contact_form_submit event', () => {
  beforeEach(() => {
    clearDataLayer()
  })

  it('pushes contact_form_submit after a successful contact form submission', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok:   true,
        json: async () => ({ success: true }),
      }),
    )

    const { ContactPage } = await import('../components/pages/ContactPage')
    render(<ContactPage />)

    // Fill required fields
    fireEvent.change(screen.getByPlaceholderText('Your name'), { target: { value: 'Jane Partner' } })
    fireEvent.change(screen.getByPlaceholderText('you@company.com'), { target: { value: 'jane@partner.com' } })
    fireEvent.change(
      screen.getByRole('combobox', { name: /enquiry type/i }),
      { target: { value: 'General enquiry' } },
    )
    fireEvent.change(
      screen.getByPlaceholderText(/tell us a little/i),
      { target: { value: 'Hello, I would like more information.' } },
    )

    fireEvent.click(screen.getByRole('button', { name: /send message/i }))

    await waitFor(() => {
      const events = getDataLayer().filter(e => e.event === 'contact_form_submit')
      expect(events).toHaveLength(1)
      expect(events[0]).toMatchObject({
        event:        'contact_form_submit',
        enquiry_type: 'General enquiry',
      })
    })

    vi.unstubAllGlobals()
  })

  it('does NOT push contact_form_submit when the API returns an error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok:     false,
        status: 500,
        json:   async () => ({ error: 'Server error' }),
      }),
    )

    const { ContactPage } = await import('../components/pages/ContactPage')
    render(<ContactPage />)

    fireEvent.change(screen.getByPlaceholderText('Your name'), { target: { value: 'Jane Partner' } })
    fireEvent.change(screen.getByPlaceholderText('you@company.com'), { target: { value: 'jane@partner.com' } })
    fireEvent.change(
      screen.getByRole('combobox', { name: /enquiry type/i }),
      { target: { value: 'General enquiry' } },
    )
    fireEvent.change(
      screen.getByPlaceholderText(/tell us a little/i),
      { target: { value: 'Hello' } },
    )

    fireEvent.click(screen.getByRole('button', { name: /send message/i }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })

    expect(getDataLayer().filter(e => e.event === 'contact_form_submit')).toHaveLength(0)

    vi.unstubAllGlobals()
  })

  it('shows a success message after submission — confirming contact_form_submit fires', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok:   true,
        json: async () => ({ success: true }),
      }),
    )

    const { ContactPage } = await import('../components/pages/ContactPage')
    render(<ContactPage />)

    fireEvent.change(screen.getByPlaceholderText('Your name'), { target: { value: 'Test User' } })
    fireEvent.change(screen.getByPlaceholderText('you@company.com'), { target: { value: 'test@example.com' } })
    fireEvent.change(
      screen.getByRole('combobox', { name: /enquiry type/i }),
      { target: { value: 'Wholesale stock' } },
    )
    fireEvent.change(
      screen.getByPlaceholderText(/tell us a little/i),
      { target: { value: 'Need 50 units of S24.' } },
    )

    fireEvent.click(screen.getByRole('button', { name: /send message/i }))

    await waitFor(() => {
      // After success the form is replaced with a success state
      expect(screen.getByRole('status')).toBeInTheDocument()
      expect(screen.getByRole('status')).toHaveTextContent(/message sent/i)
    })

    // The event must have fired
    expect(getDataLayer().filter(e => e.event === 'contact_form_submit')).toHaveLength(1)

    vi.unstubAllGlobals()
  })
})
