'use client'

import { useRouter } from 'next/navigation'
import { ArrowRight, X } from 'lucide-react'
import { useSelection } from './SelectionContext'

/** Push an event to the GTM data layer if it is present. */
function pushDataLayer(event: Record<string, unknown>) {
  if (typeof window !== 'undefined') {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ;((window as any).dataLayer = (window as any).dataLayer ?? []).push(event)
  }
}

export function BulkEnquiry() {
  const router             = useRouter()
  const { selected, clearAll } = useSelection()
  const chosen     = Object.entries(selected).filter(([, q]) => q > 0)
  const totalUnits = chosen.reduce((t, [, q]) => t + q, 0)

  if (chosen.length === 0) return null

  function buildQuoteHref(): string {
    const models     = chosen.map(([m]) => m.split('|')[0])
    const quantities = chosen.map(([, q]) => q)
    return (
      `/request-quote` +
      `?models=${encodeURIComponent(models.join(','))}` +
      `&quantities=${quantities.join(',')}`
    )
  }

  function handleContinue() {
    pushDataLayer({
      event: 'begin_checkout',
      items: chosen.map(([key, qty]) => {
        const [model, storage] = key.split('|')
        return { item_name: model, storage, quantity: qty, currency: 'NGN' }
      }),
    })
    router.push(buildQuoteHref())
  }

  return (
    <div className="bulk-summary-bar">
      <div className="bulk-summary-left">
        <strong>{totalUnits} unit{totalUnits !== 1 ? 's' : ''} selected</strong>
        <p>{chosen.map(([m, q]) => `${m.split('|')[0]} ×${q}`).join(' · ')}</p>
      </div>
      <div className="bulk-summary-actions">
        <button type="button" className="bulk-cancel-btn" onClick={clearAll} aria-label="Remove all">
          <X size={13} /> Cancel all
        </button>
        <button type="button" className="button" onClick={handleContinue}>
          Continue to quote <ArrowRight size={14} />
        </button>
      </div>
    </div>
  )
}
