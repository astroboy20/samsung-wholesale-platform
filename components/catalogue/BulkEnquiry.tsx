import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import { type Phone, formatPrice } from '@/lib/phones'

type Props = {
  phones:   Phone[]
  selected: Record<string, number>
  onSet:    (key: string, qty: number) => void
}

export function BulkEnquiry({ phones, selected, onSet }: Props) {
  const chosen     = Object.entries(selected).filter(([, q]) => q > 0)
  const totalUnits = chosen.reduce((t, [, q]) => t + q, 0)

  return (
    <div className="bulk-select-panel">
      <div className="bulk-panel-header">
        <div>
          <strong>{totalUnits} units selected</strong>
          <p>
            {chosen.length
              ? chosen.map(([m, q]) => `${m} ×${q}`).join(' · ')
              : 'Add quantities below to build a multi-model request.'}
          </p>
        </div>
        <Link
          className={chosen.length ? 'button' : 'button button-muted'}
          href={chosen.length
            ? `/request-quote?models=${encodeURIComponent(chosen.map(([m]) => m).join(','))}&quantities=${chosen.map(([, q]) => q).join(',')}`
            : '#catalogue'}
        >
          Continue to quote <ArrowRight size={14} />
        </Link>
      </div>

      <div className="bulk-table">
        <div className="bulk-row bulk-row-head">
          <span>Model</span><span>Storage</span><span>Price</span><span>Quantity</span>
        </div>
        {phones.map(phone => {
          const key = `${phone.model}|${phone.storage}`
          const qty = selected[key] || 0
          return (
            <div className={`bulk-row${qty > 0 ? ' bulk-row-active' : ''}`} key={key}>
              <span className="bulk-model">{phone.model}</span>
              <span className="bulk-storage">{phone.storage}</span>
              <span className="bulk-price">{formatPrice(phone.price)}</span>
              <div className="select-stepper">
                <button type="button" disabled={!qty} onClick={() => onSet(key, Math.max(0, qty - 1))}>−</button>
                <output aria-live="polite">{qty}</output>
                <button type="button" onClick={() => onSet(key, qty + 1)}>+</button>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
