'use client'

import Link from 'next/link'
import { useEffect, useRef } from 'react'
import { ArrowRight } from 'lucide-react'
import { motion } from 'framer-motion'
import { Photo } from '@/components/ui/Photo'
import { fadeUp } from '@/components/motion'
import type { Device } from '@/lib/supabase/types'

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
}

export function ProductCard({ device, compact = false }: ProductCardProps) {
  const isOutOfStock = device.quantity_available === 0
  const primaryImage = device.image_urls[0] ?? null
  const cardRef = useRef<HTMLElement | null>(null)
  const hasTracked = useRef(false)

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

  return (
    <motion.article
      ref={cardRef}
      className={`stock-card ${compact ? 'stock-card-compact' : ''} ${isOutOfStock ? 'stock-card-oos' : ''}`}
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
      </Link>
      <div className="stock-card-info">
        <h3>{device.model}</h3>
        <p>{device.storage_capacity} · Grade {device.grade}</p>
        <div className="stock-card-bottom">
          <strong className="stock-price">{formatPrice(device.price_ngn)}</strong>
          {!isOutOfStock ? (
            <Link className="text-link" href={`/request-quote?models=${encodeURIComponent(device.model)}`}>
              Order <ArrowRight size={13} />
            </Link>
          ) : (
            <span className="text-link text-link-disabled" aria-disabled="true">
              Out of Stock
            </span>
          )}
        </div>
      </div>
    </motion.article>
  )
}
