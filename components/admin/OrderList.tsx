'use client'

/**
 * OrderList
 *
 * Filterable, searchable, paginated orders table.
 * Includes an inline dispatch modal for Paid orders.
 *
 * Requirements: 8.1, 8.5
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { Search, ChevronLeft, ChevronRight, X } from 'lucide-react'
import { toast } from 'sonner'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface Lead {
  id: string
  full_name: string
  business_name: string
  email: string
}

interface OrderLine {
  id: string
  device_id: string
  quantity: number
  unit_price_ngn: number
  line_total_ngn: number
}

interface Order {
  id: string
  reference: string
  lead_id: string
  status: OrderStatus
  order_total_ngn: number
  created_at: string
  updated_at: string
  lead: Lead | null
  order_lines: OrderLine[]
}

type OrderStatus =
  | 'Pending Payment'
  | 'Paid'
  | 'Dispatched'
  | 'Complete'
  | 'Cancelled'

type StatusFilter = 'All' | OrderStatus

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const STATUS_FILTERS: StatusFilter[] = [
  'All',
  'Pending Payment',
  'Paid',
  'Dispatched',
  'Complete',
  'Cancelled',
]

const STATUS_COLORS: Record<OrderStatus, string> = {
  'Pending Payment': '#f59e0b',
  Paid: '#3b82f6',
  Dispatched: '#8b5cf6',
  Complete: '#22c55e',
  Cancelled: '#ef4444',
}

const PAGE_SIZE = 20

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

function StatusBadge({ status }: { status: OrderStatus }) {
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
// Dispatch Modal
// ---------------------------------------------------------------------------

interface DispatchModalProps {
  order: Order
  onClose: () => void
  onDispatched: () => void
}

function DispatchModal({ order, onClose, onDispatched }: DispatchModalProps) {
  const [quantityDispatched, setQuantityDispatched] = useState<string>('')
  const [trackingReference, setTrackingReference] = useState('')
  const [carrier, setCarrier] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function handleConfirm() {
    const qty = parseInt(quantityDispatched, 10)
    if (!qty || qty < 1) {
      toast.error('quantity_dispatched must be at least 1')
      return
    }

    setSubmitting(true)
    try {
      const res = await fetch(`/api/orders/${order.id}/dispatch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          quantity_dispatched: qty,
          tracking_reference: trackingReference || undefined,
          carrier: carrier || undefined,
        }),
      })

      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        toast.error(
          (data as { error?: string }).error ?? 'Failed to dispatch order'
        )
        return
      }

      toast.success(`Order ${order.reference} dispatched successfully`)
      onDispatched()
    } catch {
      toast.error('Network error — please try again')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.45)',
        zIndex: 1000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
      onClick={onClose}
    >
      <div
        style={{
          background: '#fff',
          borderRadius: 8,
          padding: 24,
          minWidth: 340,
          maxWidth: 420,
          boxShadow: '0 8px 32px rgba(0,0,0,0.18)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 16,
          }}
        >
          <span style={{ fontWeight: 700, fontSize: 13, color: '#1a2332' }}>
            Dispatch Order — {order.reference}
          </span>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: '#8994a2',
              padding: 0,
              display: 'flex',
              alignItems: 'center',
            }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Fields */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label
            style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 10 }}
          >
            <span style={{ color: '#4b5563', fontWeight: 600 }}>
              Quantity Dispatched <span style={{ color: '#ef4444' }}>*</span>
            </span>
            <input
              type="number"
              min={1}
              value={quantityDispatched}
              onChange={(e) => setQuantityDispatched(e.target.value)}
              style={{
                border: '1px solid #e2e8f0',
                borderRadius: 4,
                padding: '6px 8px',
                fontSize: 11,
                outline: 'none',
              }}
              placeholder="e.g. 10"
            />
          </label>

          <label
            style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 10 }}
          >
            <span style={{ color: '#4b5563', fontWeight: 600 }}>
              Tracking Reference
            </span>
            <input
              type="text"
              value={trackingReference}
              onChange={(e) => setTrackingReference(e.target.value)}
              style={{
                border: '1px solid #e2e8f0',
                borderRadius: 4,
                padding: '6px 8px',
                fontSize: 11,
                outline: 'none',
              }}
              placeholder="e.g. DHL-123456"
            />
          </label>

          <label
            style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 10 }}
          >
            <span style={{ color: '#4b5563', fontWeight: 600 }}>Carrier</span>
            <input
              type="text"
              value={carrier}
              onChange={(e) => setCarrier(e.target.value)}
              style={{
                border: '1px solid #e2e8f0',
                borderRadius: 4,
                padding: '6px 8px',
                fontSize: 11,
                outline: 'none',
              }}
              placeholder="e.g. DHL"
            />
          </label>
        </div>

        {/* Footer */}
        <div
          style={{
            display: 'flex',
            gap: 8,
            justifyContent: 'flex-end',
            marginTop: 20,
          }}
        >
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            style={{
              padding: '6px 14px',
              borderRadius: 4,
              border: '1px solid #e2e8f0',
              background: '#f9fafb',
              fontSize: 10,
              cursor: 'pointer',
              fontWeight: 600,
              color: '#4b5563',
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={submitting}
            style={{
              padding: '6px 14px',
              borderRadius: 4,
              border: 'none',
              background: '#8b5cf6',
              color: '#fff',
              fontSize: 10,
              cursor: submitting ? 'not-allowed' : 'pointer',
              fontWeight: 600,
              opacity: submitting ? 0.7 : 1,
            }}
          >
            {submitting ? 'Dispatching…' : 'Confirm Dispatch'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// OrderList Component
// ---------------------------------------------------------------------------

export default function OrderList() {
  const [orders, setOrders] = useState<Order[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('All')
  const [page, setPage] = useState(1)
  const [dispatchingOrder, setDispatchingOrder] = useState<Order | null>(null)

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // ---------------------------------------------------------------------------
  // Fetch
  // ---------------------------------------------------------------------------

  const fetchOrders = useCallback(
    async (opts: { status: StatusFilter; search: string; page: number }) => {
      setLoading(true)
      try {
        const params = new URLSearchParams()
        if (opts.status !== 'All') params.set('status', opts.status)
        if (opts.search) params.set('search', opts.search)
        params.set('page', String(opts.page))
        params.set('limit', String(PAGE_SIZE))

        const qs = params.toString() ? `?${params.toString()}` : ''
        const res = await fetch(`/api/orders${qs}`)
        if (!res.ok) throw new Error('Failed to fetch orders')
        const data = await res.json()
        setOrders(data.orders ?? [])
        setTotal(data.total ?? 0)
      } catch {
        toast.error('Could not load orders. Please try again.')
      } finally {
        setLoading(false)
      }
    },
    []
  )

  useEffect(() => {
    fetchOrders({ status: 'All', search: '', page: 1 })
  }, [fetchOrders])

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
    fetchOrders({ status, search: query, page: 1 })
  }

  function handleSearchChange(value: string) {
    setQuery(value)
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => {
      setPage(1)
      fetchOrders({ status: statusFilter, search: value, page: 1 })
    }, 300)
  }

  function handlePageChange(newPage: number) {
    setPage(newPage)
    fetchOrders({ status: statusFilter, search: query, page: newPage })
  }

  function handleDispatched() {
    setDispatchingOrder(null)
    fetchOrders({ status: statusFilter, search: query, page })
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
    <>
      {/* Dispatch modal — rendered outside the table to avoid stacking issues */}
      {dispatchingOrder && (
        <DispatchModal
          order={dispatchingOrder}
          onClose={() => setDispatchingOrder(null)}
          onDispatched={handleDispatched}
        />
      )}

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
            {loading && (
              <span style={{ fontSize: 8, color: '#8994a2', marginRight: 4 }}>
                Loading…
              </span>
            )}
            <label htmlFor="order-search">
              <Search size={11} />
              <input
                id="order-search"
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
              gridTemplateColumns: '1.2fr 1.5fr 0.9fr 0.9fr 0.5fr 0.8fr 0.8fr',
            }}
          >
            <span>REFERENCE</span>
            <span>BUYER</span>
            <span>STATUS</span>
            <span style={{ textAlign: 'right' }}>TOTAL</span>
            <span style={{ textAlign: 'center' }}>LINES</span>
            <span>CREATED</span>
            <span>ACTIONS</span>
          </div>

          {/* Empty state */}
          {orders.length === 0 && !loading && (
            <div
              style={{
                padding: '32px 16px',
                textAlign: 'center',
                color: '#8994a2',
                fontSize: 9,
              }}
            >
              No orders found.
            </div>
          )}

          {/* Rows */}
          {orders.map((order) => (
            <div
              key={order.id}
              className="data-row"
              style={{
                gridTemplateColumns: '1.2fr 1.5fr 0.9fr 0.9fr 0.5fr 0.8fr 0.8fr',
              }}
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
                {order.reference}
              </span>

              {/* Buyer */}
              <span className="device-name">
                <b>{order.lead?.full_name ?? '—'}</b>
                <small>{order.lead?.business_name ?? ''}</small>
              </span>

              {/* Status */}
              <span>
                <StatusBadge status={order.status} />
              </span>

              {/* Total */}
              <span
                style={{
                  textAlign: 'right',
                  fontWeight: 700,
                  color: '#1a2332',
                  fontSize: 10,
                }}
              >
                {formatNgn(order.order_total_ngn)}
              </span>

              {/* Line count */}
              <span
                style={{ textAlign: 'center', color: '#8994a2', fontSize: 9 }}
              >
                {order.order_lines?.length ?? 0}
              </span>

              {/* Created */}
              <span style={{ fontSize: 9, color: '#8994a2' }}>
                {formatDate(order.created_at)}
              </span>

              {/* Actions */}
              <span>
                {order.status === 'Paid' && (
                  <button
                    type="button"
                    onClick={() => setDispatchingOrder(order)}
                    style={{
                      padding: '3px 10px',
                      borderRadius: 4,
                      border: 'none',
                      background: '#8b5cf6',
                      color: '#fff',
                      fontSize: 9,
                      cursor: 'pointer',
                      fontWeight: 600,
                    }}
                  >
                    Dispatch
                  </button>
                )}
              </span>
            </div>
          ))}
        </div>

        {/* Pagination footer */}
        <div className="table-foot">
          <span>
            {total === 0
              ? 'No orders'
              : `Showing ${startIdx}–${endIdx} of ${total} order${total !== 1 ? 's' : ''}`}
          </span>
          <div>
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => handlePageChange(page - 1)}
              style={{ display: 'flex', alignItems: 'center', gap: 2 }}
            >
              <ChevronLeft size={12} /> Previous
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => handlePageChange(page + 1)}
              style={{ display: 'flex', alignItems: 'center', gap: 2 }}
            >
              Next <ChevronRight size={12} />
            </button>
          </div>
        </div>
      </div>
    </>
  )
}
