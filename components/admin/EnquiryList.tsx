'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Search } from 'lucide-react'
import { toast } from 'sonner'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface DeviceLine {
  model: string
  storage: string
  quantity: number
  grade_preference: string
}

interface Enquiry {
  id: string
  reference: string
  full_name: string
  business_name: string
  email: string
  country: string
  status: 'New' | 'Linked' | 'Archived'
  device_lines: DeviceLine[]
  notes: string | null
  submitted_at: string
}

type StatusFilter = 'All' | 'New' | 'Linked' | 'Archived'

const STATUS_FILTERS: StatusFilter[] = ['All', 'New', 'Linked', 'Archived']
const PAGE_SIZE = 25

const STATUS_COLOR: Record<string, string> = {
  New:      '#3b82f6',
  Linked:   '#22c55e',
  Archived: '#8b95a4',
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
  } catch { return iso }
}

function StatusBadge({ status }: { status: string }) {
  const color = STATUS_COLOR[status] ?? '#8994a2'
  return (
    <em style={{
      display: 'inline-flex', alignItems: 'center', gap: 4,
      fontStyle: 'normal', fontWeight: 600, color,
      background: `${color}18`, borderRadius: 4, padding: '3px 8px',
      whiteSpace: 'nowrap', fontSize: 11,
    }}>
      <i style={{ width: 6, height: 6, borderRadius: '50%', background: color, flexShrink: 0, display: 'inline-block' }} />
      {status}
    </em>
  )
}

// Shimmer skeleton cell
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

function SkeletonRow() {
  return (
    <div className="data-row" style={{ cursor: 'default' }}>
      {/* reference */}
      <span><Sk w="80%" /></span>
      {/* buyer */}
      <span className="device-name">
        <Sk w="60%" h={12} />
        <Sk w="50%" h={9} />
      </span>
      {/* company */}
      <span><Sk w="55%" /></span>
      {/* status */}
      <span><Sk w="52px" h={22} /></span>
      {/* devices */}
      <span><Sk w="40%" /></span>
      {/* country */}
      <span><Sk w="45%" /></span>
      {/* submitted */}
      <span><Sk w="60%" /></span>
      {/* expand */}
      <span />
    </div>
  )
}

// Expanded device lines panel
function DeviceLinesPanel({ lines, notes }: { lines: DeviceLine[]; notes: string | null }) {
  if (lines.length === 0) {
    return (
      <div style={{ padding: '10px 20px 14px', background: '#f8fafc', borderBottom: '1px solid #eef1f5' }}>
        <p style={{ fontSize: 11, color: '#8994a2', margin: 0 }}>No device lines recorded.</p>
      </div>
    )
  }

  return (
    <div style={{ padding: '10px 20px 14px', background: '#f8fafc', borderBottom: '1px solid #eef1f5' }}>
      {/* Device lines table */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: '2fr 1fr 0.6fr 1fr',
        gap: '0 12px',
        marginBottom: 2,
      }}>
        {/* Header */}
        {(['MODEL', 'STORAGE', 'QTY', 'GRADE PREFERENCE'] as const).map(h => (
          <span key={h} style={{
            fontSize: 9, fontWeight: 700, letterSpacing: '.07em',
            color: '#8994a2', textTransform: 'uppercase',
            padding: '0 0 6px', borderBottom: '1px solid #e8ecf2',
          }}>{h}</span>
        ))}

        {/* Rows */}
        {lines.map((line, i) => (
          <div key={i} style={{ display: 'contents' }}>
            <span style={{ fontSize: 11, fontWeight: 600, color: '#1a2332', padding: '7px 0', borderBottom: '1px solid #f1f5f9' }}>
              {line.model || '—'}
            </span>
            <span style={{ fontSize: 11, color: '#4b5563', padding: '7px 0', borderBottom: '1px solid #f1f5f9' }}>
              {line.storage || '—'}
            </span>
            <span style={{ fontSize: 11, fontWeight: 700, color: '#1a2332', padding: '7px 0', borderBottom: '1px solid #f1f5f9' }}>
              {line.quantity}
            </span>
            <span style={{ fontSize: 11, color: '#8994a2', padding: '7px 0', borderBottom: '1px solid #f1f5f9' }}>
              {line.grade_preference || 'Any grade'}
            </span>
          </div>
        ))}
      </div>

      {/* Notes */}
      {notes && (
        <p style={{ fontSize: 11, color: '#637087', margin: '10px 0 0', fontStyle: 'italic' }}>
          Note: {notes}
        </p>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function EnquiryList() {
  const [enquiries, setEnquiries] = useState<Enquiry[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('All')
  const [page, setPage] = useState(1)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const fetchEnquiries = useCallback(
    async (opts: { status: StatusFilter; search: string; page: number }) => {
      setLoading(true)
      try {
        const params = new URLSearchParams()
        if (opts.status !== 'All') params.set('status', opts.status)
        if (opts.search) params.set('search', opts.search)
        params.set('page', String(opts.page))
        params.set('limit', String(PAGE_SIZE))
        const res = await fetch(`/api/enquiries?${params}`)
        if (!res.ok) throw new Error('Failed')
        const data = await res.json()
        setEnquiries(data.enquiries ?? [])
        setTotal(data.total ?? 0)
      } catch {
        toast.error('Could not load enquiries.')
      } finally {
        setLoading(false)
      }
    },
    []
  )

  useEffect(() => {
    fetchEnquiries({ status: 'All', search: '', page: 1 })
  }, [fetchEnquiries])

  useEffect(() => () => { if (debounceRef.current) clearTimeout(debounceRef.current) }, [])

  function handleStatusChange(status: StatusFilter) {
    setStatusFilter(status)
    setPage(1)
    setExpandedId(null)
    fetchEnquiries({ status, search: query, page: 1 })
  }

  function handleSearchChange(value: string) {
    setQuery(value)
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => {
      setPage(1)
      setExpandedId(null)
      fetchEnquiries({ status: statusFilter, search: value, page: 1 })
    }, 300)
  }

  function handlePageChange(newPage: number) {
    setPage(newPage)
    setExpandedId(null)
    fetchEnquiries({ status: statusFilter, search: query, page: newPage })
  }

  function toggleExpand(id: string) {
    setExpandedId(prev => prev === id ? null : id)
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const startIdx = (page - 1) * PAGE_SIZE + 1
  const endIdx = Math.min(page * PAGE_SIZE, total)

  // 8-col: reference | buyer | company | status | devices | country | submitted | expand
  const cols = '1.1fr 1.4fr 1.1fr 0.8fr 0.6fr 0.7fr 0.9fr 32px'

  return (
    <div className="inventory-panel">
      {/* Toolbar */}
      <div className="inventory-toolbar">
        <div className="tab-row">
          {STATUS_FILTERS.map(s => (
            <button key={s} type="button"
              className={`inventory-tab${statusFilter === s ? ' selected' : ''}`}
              onClick={() => handleStatusChange(s)}>
              {s}
            </button>
          ))}
        </div>
        <div className="inventory-tools">
          <label>
            <Search size={13} />
            <input
              type="text"
              placeholder="Search reference, name, company…"
              value={query}
              onChange={e => handleSearchChange(e.target.value)}
            />
          </label>
        </div>
      </div>

      {/* Table — header + rows in grid, expanded panels outside grid */}
      <div style={{ width: '100%', overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
        {/* Header row (always a grid) */}
        <div className="data-row data-head" style={{ gridTemplateColumns: cols }}>
          <span>REFERENCE</span>
          <span>BUYER</span>
          <span>COMPANY</span>
          <span>STATUS</span>
          <span>DEVICES</span>
          <span>COUNTRY</span>
          <span>SUBMITTED</span>
          <span />
        </div>

        {/* Loading skeletons */}
        {loading && Array.from({ length: 6 }).map((_, i) => (
          <SkeletonRow key={i} />
        ))}

        {/* Empty state */}
        {!loading && enquiries.length === 0 && (
          <div style={{ padding: '40px', textAlign: 'center', color: '#8994a2', fontSize: 12 }}>
            No enquiries found.
          </div>
        )}

        {/* Data rows — each row + its panel are siblings so panel can be full width */}
        {!loading && enquiries.map(enq => {
          const isExpanded = expandedId === enq.id
          const lineCount = enq.device_lines?.length ?? 0

          return (
            <div key={enq.id}>
              {/* Main row */}
              <div
                className="data-row"
                style={{
                  gridTemplateColumns: cols,
                  cursor: 'pointer',
                  background: isExpanded ? '#f0f5ff' : undefined,
                  borderBottom: isExpanded ? '1px solid #e8edf5' : undefined,
                }}
                onClick={() => toggleExpand(enq.id)}
                role="button"
                tabIndex={0}
                onKeyDown={e => e.key === 'Enter' && toggleExpand(enq.id)}
                aria-expanded={isExpanded}
              >
                <span className="mono" style={{ fontSize: 10, fontWeight: 700 }}>{enq.reference}</span>
                <span className="device-name">
                  <b>{enq.full_name}</b>
                  <small>{enq.email}</small>
                </span>
                <span style={{ fontSize: 12 }}>{enq.business_name}</span>
                <span><StatusBadge status={enq.status} /></span>
                <span style={{ fontSize: 11, color: '#4b5563', fontWeight: lineCount > 0 ? 600 : 400 }}>
                  {lineCount} line{lineCount !== 1 ? 's' : ''}
                </span>
                <span style={{ fontSize: 11, color: '#8994a2' }}>{enq.country}</span>
                <span style={{ fontSize: 11, color: '#8994a2' }}>{formatDate(enq.submitted_at)}</span>
                <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#8994a2' }}>
                  {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                </span>
              </div>

              {/* Expanded device lines — full-width sibling, not inside the grid */}
              {isExpanded && (
                <DeviceLinesPanel lines={enq.device_lines ?? []} notes={enq.notes ?? null} />
              )}
            </div>
          )
        })}
      </div>

      <div className="table-foot">
        <span>
          {loading
            ? 'Loading…'
            : total === 0
              ? 'No enquiries'
              : `Showing ${startIdx}–${endIdx} of ${total} enquir${total !== 1 ? 'ies' : 'y'}`}
        </span>
        <div>
          <button disabled={page <= 1 || loading} onClick={() => handlePageChange(page - 1)}
            style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
            <ChevronLeft size={12} /> Previous
          </button>
          <button disabled={page >= totalPages || loading} onClick={() => handlePageChange(page + 1)}
            style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
            Next <ChevronRight size={12} />
          </button>
        </div>
      </div>
    </div>
  )
}
