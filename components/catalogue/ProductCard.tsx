'use client'

import Link from 'next/link'
import { useEffect, useRef } from 'react'
import { Plus, Minus } from 'lucide-react'
import { motion } from 'framer-motion'
import { Photo } from '@/components/ui/Photo'
import { fadeUp } from '@/components/motion'
import type { Device } from '@/lib/supabase/types'

const MOQ = 2

/** Format an integer NGN price as a localised currency string. */
export function formatPrice(n: number) {
  return '₦' + n.toLocaleString('en-NG')
}

/** Push an event to the GTM data layer if it is present. */
function pushDataLayer(event: Record<string, unknown>) {
  if (typeof window !== 'undefined') {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ;((window as any).dataLayer = (window as any).dataLayer ?? []).push(event)
  }
}

interface ProductCardProps {
  device: Device
  compact?: boolean
  qty?: number
  onSetQty?: (key: string, qty: number) => void
}

export function ProductCard({ device, compact = false, qty = 0, onSetQty }: ProductCardProps) {
  const isOutOfStock = device.quantity_available === 0
  const primaryImage = device.image_urls[0] ?? null
  const cardRef = useRef<HTMLElement | null>(null)
  const hasTracked = useRef(false)
  const key = `${device.model}|${device.storage_capacity}`

  // Push view_item when the card enters the viewport (Req 11.3)
  useEffect(() => {
    const el = cardRef.current
    if (!el) return

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && !hasTracked.current) {
          hasTracked.current = true
          pushDataLayer({
            event:     'view_item',
            item_id:   device.id,
            item_name: device.model,
            storage:   device.storage_capacity,
            grade:     device.grade,
            price:     device.price_ngn,
            currency:  'NGN',
            category:  device.series,
          })
          observer.disconnect()
        }
      },
      { threshold: 0.5 },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [device])

  function handleAdd() {
    if (!onSetQty) return
    // First press jumps to MOQ, subsequent presses increment by 1
    onSetQty(key, qty === 0 ? MOQ : qty + 1)
  }

  function handleRemove() {
    if (!onSetQty) return
    // Dropping below MOQ clears the selection entirely
    const next = qty - 1
    onSetQty(key, next < MOQ ? 0 : next)
  }

  const showStepper = !isOutOfStock && onSetQty

  return (
    <motion.article
      ref={cardRef}
      className={`stock-card ${compact ? 'stock-card-compact' : ''} ${isOutOfStock ? 'stock-card-oos' : ''} ${qty > 0 ? 'stock-card-selected' : ''}`}
      variants={fadeUp}
      whileHover={{ y: -4, boxShadow: '0 12px 32px rgba(7,27,70,.13)' }}
      transition={{ duration: 0.2 }}
    >
      <Link
        className="stock-photo"
        href={`/request-quote?models=${encodeURIComponent(device.model)}`}
        aria-label={`Request pricing for ${device.model}`}
      >
        {primaryImage ? (
          <Photo src={primaryImage} alt={device.model} sizes="(max-width: 760px) 80vw, (max-width: 1100px) 35vw, 22vw" />
        ) : (
          <div className="stock-photo-placeholder" aria-hidden="true" />
        )}
        {isOutOfStock && (
          <span className="oos-badge" aria-label="Out of Stock">Out of Stock</span>
        )}
        {qty > 0 && (
          <span className="card-qty-badge" aria-label={`${qty} units selected`}>{qty}</span>
        )}
      </Link>

      <div className="stock-card-info">
        <h3>{device.model}</h3>
        <p>{device.storage_capacity} · Grade {device.grade}</p>

        <div className="stock-card-bottom">
          <strong className="stock-price">{formatPrice(device.price_ngn)}</strong>

          {showStepper ? (
            qty === 0 ? (
              <button
                type="button"
                className="card-add-btn"
                onClick={handleAdd}
                aria-label={`Add ${device.model} (minimum ${MOQ})`}
              >
                <Plus size={14} />
              </button>
            ) : (
              <div className="card-stepper">
                <button
                  type="button"
                  onClick={handleRemove}
                  aria-label="Remove one"
                >
                  <Minus size={12} />
                </button>
                <output aria-live="polite">{qty}</output>
                <button
                  type="button"
                  onClick={handleAdd}
                  aria-label="Add one"
                >
                  <Plus size={12} />
                </button>
              </div>
            )
          ) : isOutOfStock ? (
            <span className="text-link text-link-disabled" aria-disabled="true">
              Out of Stock
            </span>
          ) : (
            <Link className="text-link" href={`/request-quote?models=${encodeURIComponent(device.model)}`}>
              Order
            </Link>
          )}
        </div>

        {showStepper && qty > 0 && (
          <p className="card-moq-hint">MOQ {MOQ} · {qty} selected</p>
        )}
        {showStepper && qty === 0 && (
          <p className="card-moq-hint">MOQ {MOQ}</p>
        )}
      </div>
    </motion.article>
  )
}
