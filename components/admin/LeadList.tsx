'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Search, ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import type { Lead } from '@/lib/admin-data'
import LeadDetail from './LeadDetail'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type StatusFilter = 'All' | Lead['status']

const STATUS_FILTERS: StatusFilter[] = [
  'All',
  'New',
  'In Review',
  'Qualified',
  'Nurturing',
  'Converted',
  'Lost',
]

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

/** Buyers table is a 7-column grid (see .data-row in globals.css). */
function SkeletonRow() {
  return (
    <div className="data-row" style={{ cursor: 'default' }}>
      <span className="device-name">
        <Sk w="55%" h={12} />
        <Sk w="45%" h={9} />
      </span>
      <span><Sk w="70%" /></span>
      <span><Sk w="60px" h={18} /></span>
      <span><Sk w="34px" /></span>
      <span><Sk w="60%" /></span>
      <span><Sk w="20px" /></span>
      <span><Sk w="50%" /></span>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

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

function StatusBadge({ status }: { status: Lead['status'] }) {
  const colorMap: Record<Lead['status'], string> = {
    New: '#3b82f6',
    'In Review': '#f59e0b',
    Qualified: '#8b5cf6',
    Nurturing: '#06b6d4',
    Converted: '#22c55e',
    Lost: '#ef4444',
  }
  const color = colorMap[status] ?? '#8b95a4'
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
        padding: '2px 6px',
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

function ScoreBadge({ score }: { score: number | null }) {
  if (score === null) return <span style={{ color: '#c0c8d2' }}>—</span>
  const color =
    score >= 70 ? '#22c55e' : score >= 40 ? '#f59e0b' : '#ef4444'
  return (
    <span
      style={{
        fontWeight: 700,
        fontSize: 10,
        color,
      }}
    >
      {score}
    </span>
  )
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

interface Props {
  initialLeads?: Lead[]
  initialTotal?: number
}

export default function LeadList({ initialLeads = [], initialTotal = 0 }: Props) {
  const [leads, setLeads] = useState<Lead[]>(initialLeads)
  const [total, setTotal] = useState(initialTotal)
  const [loading, setLoading] = useState(initialLeads.length === 0)
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('All')
  const [page, setPage] = useState(1)
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null)

  // Debounce ref for search
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // ---------------------------------------------------------------------------
  // Fetch from API
  // ---------------------------------------------------------------------------

  const fetchLeads = useCallback(
    async (opts: { status: StatusFilter; search: string; page: number }) => {
      setLoading(true)
      try {
        const params = new URLSearchParams()
        if (opts.status !== 'All') params.set('status', opts.status)
        if (opts.search) params.set('search', opts.search)
        params.set('page', String(opts.page))
        params.set('limit', String(PAGE_SIZE))

        const qs = params.toString() ? `?${params.toString()}` : ''
        const res = await fetch(`/api/leads${qs}`)
        if (!res.ok) throw new Error('Failed to fetch leads')
        const data = await res.json()
        setLeads(data.leads ?? [])
        setTotal(data.total ?? 0)
      } catch {
        toast.error('Could not load leads. Please try again.')
      } finally {
        setLoading(false)
      }
    },
    []
  )

  // Initial load if no initial data provided
  useEffect(() => {
    if (initialLeads.length === 0) {
      fetchLeads({ status: 'All', search: '', page: 1 })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Cleanup debounce on unmount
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
    fetchLeads({ status, search: query, page: 1 })
  }

  function handleSearchChange(value: string) {
    setQuery(value)
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => {
      setPage(1)
      fetchLeads({ status: statusFilter, search: value, page: 1 })
    }, 300)
  }

  function handlePageChange(newPage: number) {
    setPage(newPage)
    fetchLeads({ status: statusFilter, search: query, page: newPage })
  }

  function handleRowClick(leadId: string) {
    setSelectedLeadId(leadId)
  }

  function handleDetailClose() {
    setSelectedLeadId(null)
    // Refresh list in case status changed
    fetchLeads({ status: statusFilter, search: query, page })
  }

  // ---------------------------------------------------------------------------
  // Pagination
  // ---------------------------------------------------------------------------

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const startIdx = (page - 1) * PAGE_SIZE + 1
  const endIdx = Math.min(page * PAGE_SIZE, total)

  // ---------------------------------------------------------------------------
  // Render detail view
  // ---------------------------------------------------------------------------

  if (selectedLeadId) {
    return (
      <LeadDetail
        leadId={selectedLeadId}
        onClose={handleDetailClose}
      />
    )
  }

  // ---------------------------------------------------------------------------
  // Render list
  // ---------------------------------------------------------------------------

  return (
    <div className="inventory-panel">
      {/* Toolbar */}
      <div className="inventory-toolbar">
        {/* Status filter tabs */}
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

        {/* Search */}
        <div className="inventory-tools">
          {loading && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                fontSize: 8,
                color: '#8994a2',
                marginRight: 4,
              }}
            >
              <RefreshCw size={10} className="animate-spin" />
              Loading…
            </span>
          )}
          <label htmlFor="lead-search">
            <Search size={11} />
            <input
              id="lead-search"
              type="text"
              placeholder="Search name, company, email…"
              value={query}
              onChange={(e) => handleSearchChange(e.target.value)}
            />
          </label>
        </div>
      </div>

      {/* Table */}
      <div className="data-table">
        {/* Header row */}
        <div className="data-row data-head">
          <span>BUYER</span>
          <span>COMPANY</span>
          <span>STATUS</span>
          <span>SCORE</span>
          <span>LAST ACTIVITY</span>
          <span>ENQUIRIES</span>
          <span>COUNTRY</span>
        </div>

        {/* Loading skeleton rows */}
        {loading && Array.from({ length: 6 }).map((_, i) => (
          <SkeletonRow key={i} />
        ))}

        {/* Empty state */}
        {leads.length === 0 && !loading && (
          <div
            style={{
              padding: '32px 16px',
              textAlign: 'center',
              color: '#8994a2',
              fontSize: 9,
            }}
          >
            No leads found.
          </div>
        )}

        {/* Data rows */}
        {!loading && leads.map((lead) => (
          <div
            key={lead.id}
            className="data-row"
            style={{ cursor: 'pointer' }}
            onClick={() => handleRowClick(lead.id)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => e.key === 'Enter' && handleRowClick(lead.id)}
            aria-label={`View details for ${lead.full_name}`}
          >
            {/* Buyer name + email */}
            <span className="device-name">
              <b>{lead.full_name}</b>
              <small>{lead.email}</small>
            </span>

            {/* Company */}
            <span>{lead.business_name}</span>

            {/* Status */}
            <span>
              <StatusBadge status={lead.status} />
            </span>

            {/* Score */}
            <span>
              <ScoreBadge score={lead.score} />
            </span>

            {/* Last activity */}
            <span style={{ fontSize: 9, color: '#8994a2' }}>
              {formatDate(lead.last_activity_at)}
            </span>

            {/* Enquiry count */}
            <span>
              <b>{lead.enquiry_count}</b>
            </span>

            {/* Country */}
            <span style={{ fontSize: 9, color: '#8994a2' }}>
              {lead.country ?? '—'}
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
            ? 'No leads'
            : `Showing ${startIdx}–${endIdx} of ${total} lead${total !== 1 ? 's' : ''}`}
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
