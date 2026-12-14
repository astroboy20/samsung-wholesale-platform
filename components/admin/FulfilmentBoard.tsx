'use client'

import { useEffect, useState, useCallback } from 'react'
import { RefreshCw, Truck, Package, CheckCircle, Clock } from 'lucide-react'
import { toast } from 'sonner'

interface Lead {
  id: string
  full_name: string
  business_name: string
  country?: string | null
}

interface Order {
  id: string
  reference: string
  status: string
  order_total_ngn: number | null
  created_at: string
  updated_at: string
  lead: Lead | null
}

const STATUS_META: Record<string, { color: string; Icon: React.ElementType; label: string }> = {
  'Paid':            { color: '#f59e0b', Icon: Package,       label: 'Ready to dispatch' },
  'Dispatched':      { color: '#3b82f6', Icon: Truck,         label: 'In transit' },
  'Complete':        { color: '#22c55e', Icon: CheckCircle,   label: 'Delivered' },
  'Pending Payment': { color: '#8994a2', Icon: Clock,         label: 'Awaiting payment' },
  'Cancelled':       { color: '#ef4444', Icon: Clock,         label: 'Cancelled' },
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
  } catch { return iso }
}

function formatNGN(v: number | null): string {
  if (v == null) return '—'
  return new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 }).format(v)
}

function StatusBadge({ status }: { status: string }) {
  const meta = STATUS_META[status] ?? { color: '#8994a2', Icon: Clock, label: status }
  const { color, Icon, label } = meta
  return (
    <em style={{
      display: 'inline-flex', alignItems: 'center', gap: 5,
      fontStyle: 'normal', fontWeight: 600, color,
      background: `${color}18`, borderRadius: 4, padding: '3px 8px', whiteSpace: 'nowrap',
      fontSize: 11,
    }}>
      <Icon size={10} style={{ flexShrink: 0 }} />{label}
    </em>
  )
}

function StageCard({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div style={{
      flex: '1 1 130px', padding: '16px 20px',
      background: '#fff', border: '1px solid #e2e8f0', borderRadius: 8,
    }}>
      <div style={{ fontSize: 11, fontWeight: 600, color: '#8994a2', marginBottom: 6, textTransform: 'uppercase', letterSpacing: '0.06em' }}>{label}</div>
      <div style={{ fontSize: 28, fontWeight: 800, color, letterSpacing: '-0.04em' }}>{value}</div>
    </div>
  )
}

const FULFILMENT_TABS = ['All', 'Paid', 'Dispatched', 'Complete'] as const

export default function FulfilmentBoard() {
  const [orders, setOrders] = useState<Order[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [activeTab, setActiveTab] = useState<string>('All')

  const fetchOrders = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams({ limit: '50' })
      if (activeTab !== 'All') params.set('status', activeTab)
      const res = await fetch(`/api/orders?${params}`)
      if (!res.ok) throw new Error('Failed')
      const data = await res.json()
      setOrders(data.orders ?? [])
      setTotal(data.total ?? 0)
    } catch {
      toast.error('Could not load fulfilment data.')
    } finally {
      setLoading(false)
    }
  }, [activeTab])

  useEffect(() => { fetchOrders() }, [fetchOrders])

  const readyToDispatch = orders.filter(o => o.status === 'Paid').length
  const dispatched      = orders.filter(o => o.status === 'Dispatched').length
  const completed       = orders.filter(o => o.status === 'Complete').length

  return (
    <div className="inventory-panel">
      {/* Stage overview */}
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', padding: '16px 20px', borderBottom: '1px solid #f0f2f5' }}>
        <StageCard label="Ready to dispatch" value={readyToDispatch} color="#f59e0b" />
        <StageCard label="In transit"        value={dispatched}      color="#3b82f6" />
        <StageCard label="Completed"         value={completed}       color="#22c55e" />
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

      {/* Filter tabs */}
      <div className="inventory-toolbar">
        <div className="tab-row">
          {FULFILMENT_TABS.map(s => (
            <button key={s} className={`inventory-tab${activeTab === s ? ' selected' : ''}`}
              onClick={() => setActiveTab(s)}>
              {s === 'Paid' ? 'Ready to Dispatch' : s}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="data-table">
        <div className="data-row data-head" style={{ gridTemplateColumns: '1.1fr 1.6fr 1fr 1.1fr 1.1fr 0.9fr' }}>
          <span>REFERENCE</span>
          <span>BUYER</span>
          <span>DESTINATION</span>
          <span>VALUE</span>
          <span>STATUS</span>
          <span>UPDATED</span>
        </div>

        {loading && orders.length === 0 && (
          <div style={{ padding: '40px', textAlign: 'center', color: '#8994a2', fontSize: 12 }}>Loading…</div>
        )}
        {!loading && orders.length === 0 && (
          <div style={{ padding: '40px', textAlign: 'center', color: '#8994a2', fontSize: 12 }}>No orders in this stage.</div>
        )}

        {orders.map(o => (
          <div key={o.id} className="data-row" style={{ gridTemplateColumns: '1.1fr 1.6fr 1fr 1.1fr 1.1fr 0.9fr' }}>
            <span style={{ fontFamily: 'monospace', fontSize: 11, fontWeight: 600, color: '#1a2332' }}>
              {o.reference}
            </span>
            <span className="device-name">
              <b>{o.lead?.full_name ?? '—'}</b>
              <small>{o.lead?.business_name ?? ''}</small>
            </span>
            <span style={{ fontSize: 11, color: '#4b5563' }}>
              {(o.lead as (Lead & { country?: string | null }) | null)?.country ?? '—'}
            </span>
            <span style={{ fontWeight: 700, fontSize: 12, color: '#1a2332' }}>{formatNGN(o.order_total_ngn)}</span>
            <span><StatusBadge status={o.status} /></span>
            <span style={{ fontSize: 11, color: '#8994a2' }}>{formatDate(o.updated_at)}</span>
          </div>
        ))}
      </div>

      <div className="table-foot">
        <span>{total.toLocaleString()} order{total !== 1 ? 's' : ''}</span>
      </div>
    </div>
  )
}
