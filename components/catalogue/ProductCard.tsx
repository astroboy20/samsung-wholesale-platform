'use client'

import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import { motion } from 'framer-motion'
import { Photo } from '@/components/ui/Photo'
import { fadeUp } from '@/components/motion'
import { type Phone, formatPrice } from '@/lib/phones'

export function ProductCard({ phone, compact = false }: { phone: Phone; compact?: boolean }) {
  return (
    <motion.article
      className={`stock-card ${compact ? 'stock-card-compact' : ''}`}
      variants={fadeUp}
      whileHover={{ y: -4, boxShadow: '0 12px 32px rgba(7,27,70,.13)' }}
      transition={{ duration: 0.2 }}
    >
      <Link
        className="stock-photo"
        href={`/request-quote?models=${encodeURIComponent(phone.model)}`}
        aria-label={`Request pricing for ${phone.model}`}
      >
        <Photo src={phone.image} alt={phone.model} sizes="(max-width: 760px) 80vw, (max-width: 1100px) 35vw, 22vw" />
      </Link>
      <div className="stock-card-info">
        <h3>{phone.model}</h3>
        <p>{phone.storage}</p>
        <div className="stock-card-bottom">
          <strong className="stock-price">{formatPrice(phone.price)}</strong>
          <Link className="text-link" href={`/request-quote?models=${encodeURIComponent(phone.model)}`}>
            Order <ArrowRight size={13} />
          </Link>
        </div>
      </div>
    </motion.article>
  )
}
