'use client'

/**
 * QuotationList
 *
 * Searchable, filterable list of quotations. Clicking a row opens the
 * QuotationEditor for that quotation.
 *
 * Requirements: 7.1
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { Search, ChevronLeft, ChevronRight } from 'lucide-react'
import { toast } from 'sonner'
import QuotationEditor from './QuotationEditor'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface Lead {
  id: string
  full_name: string
  business_name: string
  email: string
  status: string
}

interface Quotation {
  id: string
  reference: string
  version: number
  lead_id: string
  created_by: string | null
  approved_by: string | null
  status:
    | 'Draft'
    | 'Pending Approval'
    | 'Approved'
    | 'Sent'
    | 'Accepted'
    | 'Expired'
    | 'Cancelled'
  total_ngn: number
  validity_expires_at: string | null
  sent_at: string | null
  accepted_at: string | null
  created_at: string
  updated_at: string
  lead: Lead | null
}

type StatusFilter =
  | 'All'
  | 'Draft'
  | 'Pending Approval'
  | 'Approved'
  | 'Sent'
  | 'Accepted'
  | 'Expired'
  | 'Cancelled'

const STATUS_FILTERS: StatusFilter[] = [
  'All',
  'Draft',
  'Pending Approval',
  'Approved',
  'Sent',
  'Accepted',
  'Expired',
  'Cancelled',
]

const STATUS_COLORS: Record<string, string> = {
  Draft: '#8b95a4',
  'Pending Approval': '#f59e0b',
  Approved: '#3b82f6',
  Sent: '#8b5cf6',
  Accepted: '#22c55e',
  Expired: '#ef4444',
  Cancelled: '#ef4444',
}

const PAGE_SIZE = 20

// ---------------------------------------------------------------------------
// Skeleton
// ---------------------------------------------------------------------------

function Sk({ w = '70%', h = 11 }: { w?: string; h?: number }) {
  return (
    <span style={{
      display: 'inline-block', width: w, height: h,
      borderRadius: 3, flexShrink: 0,
      background: 'linear-gradient(90deg,#eef1f5 25%,#e2e6ec 50%,#eef1f5 75%)',
      backgroundSize: '200% 100%',
      animation: 'skeleton-shimmer 1.4s ease-in-out infinite',
    }} />
  )
}

function SkeletonRow({ cols }: { cols: string }) {
  return (
    <div className="data-row" style={{ gridTemplateColumns: cols, cursor: 'default' }}>
      <span><Sk w="75%" /></span>
      <span className="device-name">
        <Sk w="55%" h={12} />
        <Sk w="45%" h={9} />
      </span>
      <span><Sk w="20px" /></span>
      <span><Sk w="60px" h={22} /></span>
      <span style={{ textAlign: 'right' }}><Sk w="55%" /></span>
      <span><Sk w="60%" /></span>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatNgn(amount: number): string {
  return `₦${amount.toLocaleString('en-NG')}`
}

function formatDate(iso: string | null): string {
  if (!iso) return '—'
  try {
    return new Date(iso).toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    })
  } catch {
    return iso
  }
}

function StatusBadge({ status }: { status: string }) {
  const color = STATUS_COLORS[status] ?? '#8b95a4'
  return (
    <em
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
        fontSize: 9,
        fontStyle: 'normal',
        fontWeight: 600,
        color,
        background: `${color}18`,
        borderRadius: 4,
        padding: '2px 7px',
        whiteSpace: 'nowrap',
      }}
    >
      <i
        style={{
          display: 'inline-block',
          width: 5,
          height: 5,
          borderRadius: '50%',
          background: color,
          flexShrink: 0,
        }}
      />
      {status}
    </em>
  )
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function QuotationList() {
  const [quotations, setQuotations] = useState<Quotation[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('All')
  const [page, setPage] = useState(1)
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // ---------------------------------------------------------------------------
  // Fetch
  // ---------------------------------------------------------------------------

  const fetchQuotations = useCallback(
    async (opts: { status: StatusFilter; search: string; page: number }) => {
      setLoading(true)
      try {
        const params = new URLSearchParams()
        if (opts.status !== 'All') params.set('status', opts.status)
        if (opts.search) params.set('search', opts.search)
        params.set('page', String(opts.page))
        params.set('limit', String(PAGE_SIZE))

        const qs = params.toString() ? `?${params.toString()}` : ''
        const res = await fetch(`/api/quotations${qs}`)
        if (!res.ok) throw new Error('Failed to fetch quotations')
        const data = await res.json()
        setQuotations(data.quotations ?? [])
        setTotal(data.total ?? 0)
      } catch {
        toast.error('Could not load quotations. Please try again.')
      } finally {
        setLoading(false)
      }
    },
    []
  )

  useEffect(() => {
    fetchQuotations({ status: 'All', search: '', page: 1 })
  }, [fetchQuotations])

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current)
    }
  }, [])

  // ---------------------------------------------------------------------------
  // Handlers
  // ---------------------------------------------------------------------------

  function handleStatusChange(status: StatusFilter) {
    setStatusFilter(status)
    setPage(1)
    fetchQuotations({ status, search: query, page: 1 })
  }

  function handleSearchChange(value: string) {
    setQuery(value)
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => {
      setPage(1)
      fetchQuotations({ status: statusFilter, search: value, page: 1 })
    }, 300)
  }

  function handlePageChange(newPage: number) {
    setPage(newPage)
    fetchQuotations({ status: statusFilter, search: query, page: newPage })
  }

  function handleClose() {
    setSelectedId(null)
    fetchQuotations({ status: statusFilter, search: query, page })
  }

  // ---------------------------------------------------------------------------
  // Detail view
  // ---------------------------------------------------------------------------

  if (selectedId) {
    return (
      <QuotationEditor
        quotationId={selectedId}
        onClose={handleClose}
        onSaved={handleClose}
      />
    )
  }

  // ---------------------------------------------------------------------------
  // Pagination
  // ---------------------------------------------------------------------------

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const startIdx = (page - 1) * PAGE_SIZE + 1
  const endIdx = Math.min(page * PAGE_SIZE, total)

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  return (
    <div className="inventory-panel">
      {/* Toolbar */}
      <div className="inventory-toolbar">
        <div className="tab-row" style={{ flexWrap: 'wrap' }}>
          {STATUS_FILTERS.map((s) => (
            <button
              key={s}
              type="button"
              className={`inventory-tab${statusFilter === s ? ' selected' : ''}`}
              onClick={() => handleStatusChange(s)}
            >
              {s}
            </button>
          ))}
        </div>

        <div className="inventory-tools">
          <label htmlFor="quot-search">
            <Search size={11} />
            <input
              id="quot-search"
              type="text"
              placeholder="Search reference or buyer…"
              value={query}
              onChange={(e) => handleSearchChange(e.target.value)}
            />
          </label>
        </div>
      </div>

      {/* Table */}
      <div className="data-table">
        {/* Header */}
        <div
          className="data-row data-head"
          style={{
            gridTemplateColumns: '1.2fr 1.5fr 0.7fr 1fr 0.8fr 0.9fr',
          }}
        >
          <span>REFERENCE</span>
          <span>BUYER</span>
          <span>VERSION</span>
          <span>STATUS</span>
          <span style={{ textAlign: 'right' }}>TOTAL</span>
          <span>CREATED</span>
        </div>

        {/* Loading skeletons */}
        {loading && Array.from({ length: 6 }).map((_, i) => (
          <SkeletonRow key={i} cols="1.2fr 1.5fr 0.7fr 1fr 0.8fr 0.9fr" />
        ))}

        {/* Empty state */}
        {!loading && quotations.length === 0 && (
          <div
            style={{
              padding: '32px 16px',
              textAlign: 'center',
              color: '#8994a2',
              fontSize: 9,
            }}
          >
            No quotations found.
          </div>
        )}

        {/* Rows */}
        {!loading && quotations.map((quot) => (
          <div
            key={quot.id}
            className="data-row"
            style={{
              cursor: 'pointer',
              gridTemplateColumns: '1.2fr 1.5fr 0.7fr 1fr 0.8fr 0.9fr',
            }}
            onClick={() => setSelectedId(quot.id)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => e.key === 'Enter' && setSelectedId(quot.id)}
            aria-label={`Open quotation ${quot.reference}`}
          >
            {/* Reference */}
            <span
              style={{
                fontFamily: 'monospace',
                fontSize: 10,
                fontWeight: 700,
                color: '#1a2332',
              }}
            >
              {quot.reference}
            </span>

            {/* Buyer */}
            <span className="device-name">
              <b>{quot.lead?.full_name ?? '—'}</b>
              <small>{quot.lead?.business_name ?? ''}</small>
            </span>

            {/* Version */}
            <span style={{ color: '#8994a2', fontSize: 9 }}>v{quot.version}</span>

            {/* Status */}
            <span>
              <StatusBadge status={quot.status} />
            </span>

            {/* Total */}
            <span style={{ textAlign: 'right', fontWeight: 700, color: '#1a2332', fontSize: 10 }}>
              {formatNgn(quot.total_ngn)}
            </span>

            {/* Created */}
            <span style={{ fontSize: 9, color: '#8994a2' }}>
              {formatDate(quot.created_at)}
            </span>
          </div>
        ))}
      </div>

      {/* Pagination footer */}
      <div className="table-foot">
        <span>
          {loading
            ? 'Loading…'
            : total === 0
              ? 'No quotations'
              : `Showing ${startIdx}–${endIdx} of ${total} quotation${total !== 1 ? 's' : ''}`}
        </span>
        <div>
          <button
            type="button"
            disabled={page <= 1 || loading}
            onClick={() => handlePageChange(page - 1)}
            style={{ display: 'flex', alignItems: 'center', gap: 2 }}
          >
            <ChevronLeft size={12} /> Previous
          </button>
          <button
            type="button"
            disabled={page >= totalPages || loading}
            onClick={() => handlePageChange(page + 1)}
            style={{ display: 'flex', alignItems: 'center', gap: 2 }}
          >
            Next <ChevronRight size={12} />
          </button>
        </div>
      </div>
    </div>
  )
}
