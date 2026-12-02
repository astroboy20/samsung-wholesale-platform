'use client'

import { useRouter } from 'next/navigation'
import { ArrowRight } from 'lucide-react'
import { formatPrice } from './ProductCard'
import type { Device } from '@/lib/supabase/types'

type Props = {
  devices:  Device[]
  selected: Record<string, number>
  onSet:    (key: string, qty: number) => void
}

/** Push an event to the GTM data layer if it is present. */
function pushDataLayer(event: Record<string, unknown>) {
  if (typeof window !== 'undefined') {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ;((window as any).dataLayer = (window as any).dataLayer ?? []).push(event)
  }
}

export function BulkEnquiry({ devices, selected, onSet }: Props) {
  const router     = useRouter()
  const chosen     = Object.entries(selected).filter(([, q]) => q > 0)
  const totalUnits = chosen.reduce((t, [, q]) => t + q, 0)
  const hasItems   = chosen.length > 0

  /**
   * Build the quote URL preserving the model/quantity pre-population that
   * QuoteForm and QuotePage read from search params.
   * Format: /request-quote?models=Model A,Model B&quantities=10,5
   */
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
    if (!hasItems) {
      // Scroll the catalogue into view when nothing is selected
      document.getElementById('catalogue')?.scrollIntoView({ behavior: 'smooth' })
      return
    }

    // Fire GTM begin_checkout event (Req 11.5)
    pushDataLayer({
      event:    'begin_checkout',
      items: chosen.map(([key, qty]) => {
        const [model, storage] = key.split('|')
        const device = devices.find(
          d => d.model === model && d.storage_capacity === storage
        )
        return {
          item_id:   device?.id ?? key,
          item_name: model,
          storage,
          quantity:  qty,
          price:     device?.price_ngn ?? 0,
          currency:  'NGN',
        }
      }),
    })

    router.push(buildQuoteHref())
  }

  return (
    <div className="bulk-select-panel">
      <div className="bulk-panel-header">
        <div>
          <strong>{totalUnits} units selected</strong>
          <p>
            {hasItems
              ? chosen.map(([m, q]) => `${m.split('|')[0]} ×${q}`).join(' · ')
              : 'Add quantities below to build a multi-model request.'}
          </p>
        </div>
        <button
          type="button"
          className={hasItems ? 'button' : 'button button-muted'}
          onClick={handleContinue}
        >
          Continue to quote <ArrowRight size={14} />
        </button>
      </div>

      <div className="bulk-table">
        <div className="bulk-row bulk-row-head">
          <span>Model</span><span>Storage</span><span>Price</span><span>Quantity</span>
        </div>
        {devices.map(device => {
          const key   = `${device.model}|${device.storage_capacity}`
          const qty   = selected[key] || 0
          const isOos = device.quantity_available === 0
          return (
            <div
              className={`bulk-row${qty > 0 ? ' bulk-row-active' : ''}${isOos ? ' bulk-row-oos' : ''}`}
              key={device.id}
            >
              <span className="bulk-model">{device.model}</span>
              <span className="bulk-storage">{device.storage_capacity}</span>
              <span className="bulk-price">{formatPrice(device.price_ngn)}</span>
              <div className="select-stepper">
                {isOos ? (
                  <span className="bulk-oos-label">Out of Stock</span>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={!qty}
                      onClick={() => onSet(key, Math.max(0, qty - 1))}
                    >
                      −
                    </button>
                    <output aria-live="polite">{qty}</output>
                    <button type="button" onClick={() => onSet(key, qty + 1)}>
                      +
                    </button>
                  </>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
