import { Suspense } from 'react'
import QuotationList from '@/components/admin/QuotationList'

/**
 * Quotations list page — Server Component.
 * Requirements: 7.1 – 7.5
 */
export default function QuotationsPage() {
  return (
    <Suspense
      fallback={
        <div
          style={{
            padding: '48px 20px',
            textAlign: 'center',
            color: '#8994a2',
            fontSize: 9,
          }}
        >
          Loading quotations…
        </div>
      }
    >
      <QuotationList />
    </Suspense>
  )
}
