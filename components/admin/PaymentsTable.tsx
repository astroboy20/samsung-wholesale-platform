'use client'

import { useEffect, useState, useCallback } from 'react'
import { RefreshCw, CheckCircle, Clock, XCircle, AlertTriangle } from 'lucide-react'
import { toast } from 'sonner'

// ---------------------------------------------------------------------------
// Types — mirrors the orders API response (lead is a nested object)
// ---------------------------------------------------------------------------

interface Lead {
  id: string
  full_name: string
  business_name: string
  email: string
}

interface Order {
  id: string
  reference: string
  status: string
  order_total_ngn: number | null
  created_at: string
  lead: Lead | null
}

const STATUS_COLOR: Record<string, string> = {
  'Paid':            '#22c55e',
  'Pending Payment': '#f59e0b',
  'Dispatched':      '#3b82f6',
  'Complete':        '#22c55e',
  'Cancelled':       '#ef4444',
}

function formatNGN(amount: number | null): string {
  if (amount == null) return '—'
  return new Intl.NumberFormat('en-NG', {
    style: 'currency', currency: 'NGN', maximumFractionDigits: 0,
  }).format(amount)
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
  } catch { return iso }
}

function StatusBadge({ status }: { status: string }) {
  const color = STATUS_COLOR[status] ?? '#8994a2'
  const Icon =
    status === 'Paid' || status === 'Complete' ? CheckCircle
    : status === 'Cancelled' ? XCircle
    : status === 'Dispatched' ? AlertTriangle
    : Clock
  return (
    <em style={{
      display: 'inline-flex', alignItems: 'center', gap: 4,
      fontStyle: 'normal', fontWeight: 600, color,
      background: `${color}18`, borderRadius: 4, padding: '3px 8px', whiteSpace: 'nowrap',
      fontSize: 11,
    }}>
      <Icon size={10} style={{ flexShrink: 0 }} />{status}
    </em>
  )
}

// ---------------------------------------------------------------------------
// Summary card
// ---------------------------------------------------------------------------

function SummaryCard({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <div style={{
      flex: '1 1 160px', padding: '16px 20px',
      background: '#fff', border: '1px solid #e2e8f0', borderRadius: 8,
    }}>
      <div style={{ fontSize: 11, fontWeight: 600, color: '#8994a2', marginBottom: 6, textTransform: 'uppercase', letterSpacing: '0.06em' }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 800, color, letterSpacing: '-0.03em' }}>{value}</div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

const PAGE_SIZE = 25

export default function PaymentsTable() {
  const [orders, setOrders] = useState<Order[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [page, setPage] = useState(0)
  const [statusFilter, setStatusFilter] = useState('All')

  const STATUS_TABS = ['All', 'Pending Payment', 'Paid', 'Dispatched', 'Complete', 'Cancelled']

  const fetchOrders = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(page * PAGE_SIZE) })
      if (statusFilter !== 'All') params.set('status', statusFilter)
      const res = await fetch(`/api/orders?${params}`)
      if (!res.ok) throw new Error('Failed to fetch orders')
      const data = await res.json()
      setOrders(data.orders ?? [])
      setTotal(data.total ?? 0)
    } catch {
      toast.error('Could not load payment data.')
    } finally {
      setLoading(false)
    }
  }, [page, statusFilter])

  useEffect(() => { fetchOrders() }, [fetchOrders])

  const totalPages = Math.ceil(total / PAGE_SIZE)

  const totalValue   = orders.reduce((s, o) => s + (o.order_total_ngn ?? 0), 0)
  const paidValue    = orders.filter(o => o.status === 'Paid' || o.status === 'Complete').reduce((s, o) => s + (o.order_total_ngn ?? 0), 0)
  const pendingValue = orders.filter(o => o.status === 'Pending Payment').reduce((s, o) => s + (o.order_total_ngn ?? 0), 0)

  return (
    <div className="inventory-panel">
      {/* Summary cards */}
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', padding: '16px 20px', borderBottom: '1px solid #f0f2f5' }}>
        <SummaryCard label="Total order value"     value={formatNGN(totalValue)}   color="#1a2332" />
        <SummaryCard label="Collected"             value={formatNGN(paidValue)}    color="#22c55e" />
        <SummaryCard label="Pending collection"    value={formatNGN(pendingValue)} color="#f59e0b" />
        <div style={{ display: 'flex', alignItems: 'center', marginLeft: 'auto' }}>
          <button onClick={fetchOrders} disabled={loading} style={{
            display: 'flex', alignItems: 'center', gap: 6,
            padding: '8px 14px', borderRadius: 6, border: '1px solid #e2e8f0',
            background: '#f9fafb', color: '#4b5563', fontSize: 11, fontWeight: 600,
            cursor: loading ? 'not-allowed' : 'pointer', opacity: loading ? 0.6 : 1,
          }}>
            <RefreshCw size={12} />Refresh
          </button>
        </div>
      </div>

      {/* Status tabs */}
      <div className="inventory-toolbar">
        <div className="tab-row">
          {STATUS_TABS.map(s => (
            <button key={s} className={`inventory-tab${statusFilter === s ? ' selected' : ''}`}
              onClick={() => { setStatusFilter(s); setPage(0) }}>
              {s}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="data-table">
        <div className="data-row data-head" style={{ gridTemplateColumns: '1.1fr 1.6fr 1.1fr 1.1fr 0.9fr' }}>
          <span>REFERENCE</span>
          <span>BUYER</span>
          <span>ORDER TOTAL</span>
          <span>STATUS</span>
          <span>DATE</span>
        </div>

        {loading && orders.length === 0 && (
          <div style={{ padding: '40px', textAlign: 'center', color: '#8994a2', fontSize: 12 }}>Loading…</div>
        )}
        {!loading && orders.length === 0 && (
          <div style={{ padding: '40px', textAlign: 'center', color: '#8994a2', fontSize: 12 }}>No orders found.</div>
        )}

        {orders.map(o => (
          <div key={o.id} className="data-row" style={{ gridTemplateColumns: '1.1fr 1.6fr 1.1fr 1.1fr 0.9fr' }}>
            <span style={{ fontFamily: 'monospace', fontSize: 11, fontWeight: 600, color: '#1a2332' }}>
              {o.reference}
            </span>
            <span className="device-name">
              <b>{o.lead?.full_name ?? '—'}</b>
              <small>{o.lead?.business_name ?? ''}</small>
            </span>
            <span style={{ fontWeight: 700, fontSize: 12, color: '#1a2332' }}>
              {formatNGN(o.order_total_ngn)}
            </span>
            <span><StatusBadge status={o.status} /></span>
            <span style={{ fontSize: 11, color: '#8994a2' }}>{formatDate(o.created_at)}</span>
          </div>
        ))}
      </div>

      <div className="table-foot">
        <span>{total.toLocaleString()} order{total !== 1 ? 's' : ''}</span>
        {totalPages > 1 && (
          <div>
            <button onClick={() => setPage(p => Math.max(0, p - 1))} disabled={page === 0 || loading}>← Prev</button>
            <span style={{ padding: '0 8px', fontSize: 11, color: '#8994a2' }}>Page {page + 1} of {totalPages}</span>
            <button onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))} disabled={page >= totalPages - 1 || loading}>Next →</button>
          </div>
        )}
      </div>
    </div>
  )
}
