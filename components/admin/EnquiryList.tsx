'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Search, ChevronLeft, ChevronRight } from 'lucide-react'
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

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function EnquiryList() {
  const [enquiries, setEnquiries] = useState<Enquiry[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('All')
  const [page, setPage] = useState(1)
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
    fetchEnquiries({ status, search: query, page: 1 })
  }

  function handleSearchChange(value: string) {
    setQuery(value)
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => {
      setPage(1)
      fetchEnquiries({ status: statusFilter, search: value, page: 1 })
    }, 300)
  }

  function handlePageChange(newPage: number) {
    setPage(newPage)
    fetchEnquiries({ status: statusFilter, search: query, page: newPage })
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const startIdx = (page - 1) * PAGE_SIZE + 1
  const endIdx = Math.min(page * PAGE_SIZE, total)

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
          {loading && <span style={{ fontSize: 11, color: '#8994a2' }}>Loading…</span>}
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

      {/* Table */}
      <div className="data-table">
        {/* 7-column layout: reference | buyer | company | status | devices | country | submitted */}
        <div className="data-row data-head">
          <span>REFERENCE</span>
          <span>BUYER</span>
          <span>COMPANY</span>
          <span>STATUS</span>
          <span>DEVICES</span>
          <span>COUNTRY</span>
          <span>SUBMITTED</span>
        </div>

        {!loading && enquiries.length === 0 && (
          <div style={{ padding: '40px', textAlign: 'center', color: '#8994a2', fontSize: 12 }}>
            No enquiries found.
          </div>
        )}

        {enquiries.map(enq => (
          <div key={enq.id} className="data-row">
            <span className="mono">{enq.reference}</span>
            <span className="device-name">
              <b>{enq.full_name}</b>
              <small>{enq.email}</small>
            </span>
            <span style={{ fontSize: 12 }}>{enq.business_name}</span>
            <span><StatusBadge status={enq.status} /></span>
            <span style={{ fontSize: 11, color: '#4b5563' }}>
              {enq.device_lines?.length ?? 0} line{(enq.device_lines?.length ?? 0) !== 1 ? 's' : ''}
            </span>
            <span style={{ fontSize: 11, color: '#8994a2' }}>{enq.country}</span>
            <span style={{ fontSize: 11, color: '#8994a2' }}>{formatDate(enq.submitted_at)}</span>
          </div>
        ))}
      </div>

      <div className="table-foot">
        <span>
          {total === 0
            ? 'No enquiries'
            : `Showing ${startIdx}–${endIdx} of ${total} enquir${total !== 1 ? 'ies' : 'y'}`}
        </span>
        <div>
          <button disabled={page <= 1} onClick={() => handlePageChange(page - 1)}>
            <ChevronLeft size={12} /> Previous
          </button>
          <button disabled={page >= totalPages} onClick={() => handlePageChange(page + 1)}>
            Next <ChevronRight size={12} />
          </button>
        </div>
      </div>
    </div>
  )
}
