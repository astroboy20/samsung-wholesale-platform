'use client'

/**
 * MCPRegistry
 *
 * Admin monitoring panel for MCP tool invocations. Displays recent
 * mcp_tool_logs rows — tool name, identity, outcome, http_status,
 * invoked_at — and shows rate-limit hit counts per tool.
 *
 * Supports filtering by tool name and date range, with pagination.
 *
 * Requirements: 12.5
 */

import { useCallback, useEffect, useState } from 'react'
import {
  RefreshCw,
  ShieldAlert,
  CheckCircle,
  XCircle,
  AlertTriangle,
  Filter,
  TrendingDown,
} from 'lucide-react'
import { toast } from 'sonner'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type Outcome = 'success' | 'error' | 'rate_limited' | 'validation_error'

interface McpToolLog {
  id: string
  tool_name: string
  identity: string
  outcome: Outcome
  http_status: number
  invoked_at: string
}

interface RateLimitHit {
  tool_name: string
  count: number
}

interface LogsResponse {
  logs: McpToolLog[]
  total: number
  rate_limit_hits: RateLimitHit[]
  tool_names: string[]
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const OUTCOME_COLOR: Record<Outcome, string> = {
  success: '#22c55e',
  error: '#ef4444',
  rate_limited: '#f59e0b',
  validation_error: '#8b5cf6',
}

const OUTCOME_LABEL: Record<Outcome, string> = {
  success: 'Success',
  error: 'Error',
  rate_limited: 'Rate limited',
  validation_error: 'Validation error',
}

const PAGE_SIZE = 50

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
  } catch {
    return iso
  }
}

function getDefaultFrom(): string {
  // Default to the last 7 days
  const d = new Date()
  d.setDate(d.getDate() - 7)
  d.setHours(0, 0, 0, 0)
  return d.toISOString().slice(0, 16) // "YYYY-MM-DDTHH:mm" for datetime-local input
}

function getDefaultTo(): string {
  const d = new Date()
  d.setHours(23, 59, 59, 999)
  return d.toISOString().slice(0, 16)
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function OutcomeBadge({ outcome }: { outcome: Outcome }) {
  const color = OUTCOME_COLOR[outcome] ?? '#8994a2'
  const label = OUTCOME_LABEL[outcome] ?? outcome
  const Icon =
    outcome === 'success'
      ? CheckCircle
      : outcome === 'rate_limited'
        ? TrendingDown
        : outcome === 'validation_error'
          ? AlertTriangle
          : XCircle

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
      <Icon size={9} style={{ flexShrink: 0 }} />
      {label}
    </em>
  )
}

function HttpStatusBadge({ status }: { status: number }) {
  const color =
    status >= 200 && status < 300
      ? '#22c55e'
      : status === 429
        ? '#f59e0b'
        : status >= 400
          ? '#ef4444'
          : '#8994a2'
  return (
    <span
      style={{
        fontSize: 9,
        fontWeight: 700,
        color,
        background: `${color}14`,
        borderRadius: 4,
        padding: '2px 6px',
        fontFamily: 'monospace',
      }}
    >
      {status}
    </span>
  )
}

// ---------------------------------------------------------------------------
// Rate-limit summary cards
// ---------------------------------------------------------------------------

interface RateLimitSummaryProps {
  hits: RateLimitHit[]
}

function RateLimitSummary({ hits }: RateLimitSummaryProps) {
  if (hits.length === 0) {
    return (
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '10px 14px',
          background: '#f0fdf4',
          border: '1px solid #bbf7d0',
          borderRadius: 6,
          marginBottom: 16,
          fontSize: 10,
          color: '#166534',
        }}
      >
        <CheckCircle size={13} color="#22c55e" />
        No rate-limit hits in the selected range.
      </div>
    )
  }

  return (
    <div style={{ marginBottom: 16 }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          marginBottom: 8,
          fontSize: 10,
          fontWeight: 700,
          color: '#1a2332',
        }}
      >
        <ShieldAlert size={13} color="#f59e0b" />
        Rate-limit hits by tool
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {hits.map((hit) => (
          <div
            key={hit.tool_name}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              padding: '8px 12px',
              background: '#fffbeb',
              border: '1px solid #fde68a',
              borderRadius: 6,
              minWidth: 160,
            }}
          >
            <div style={{ flex: 1 }}>
              <div
                style={{
                  fontSize: 10,
                  fontWeight: 700,
                  color: '#1a2332',
                  fontFamily: 'monospace',
                }}
              >
                {hit.tool_name}
              </div>
              <div style={{ fontSize: 9, color: '#8994a2', marginTop: 2 }}>
                Rate-limited calls
              </div>
            </div>
            <span
              style={{
                fontSize: 20,
                fontWeight: 800,
                color: '#d97706',
                lineHeight: 1,
              }}
            >
              {hit.count}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Log row
// ---------------------------------------------------------------------------

function LogRow({ log }: { log: McpToolLog }) {
  return (
    <div
      className="data-row"
      style={{
        gridTemplateColumns: '1.4fr 1fr 1fr 0.5fr 1.3fr',
      }}
    >
      <span
        style={{
          fontSize: 10,
          fontWeight: 600,
          color: '#1a2332',
          fontFamily: 'monospace',
        }}
      >
        {log.tool_name}
      </span>
      <span style={{ fontSize: 9, color: '#4b5563' }}>
        {log.identity === 'anonymous' ? (
          <em style={{ color: '#8994a2' }}>anonymous</em>
        ) : (
          log.identity
        )}
      </span>
      <span>
        <OutcomeBadge outcome={log.outcome} />
      </span>
      <span>
        <HttpStatusBadge status={log.http_status} />
      </span>
      <span style={{ fontSize: 9, color: '#8994a2' }}>
        {formatDateTime(log.invoked_at)}
      </span>
    </div>
  )
}

// ---------------------------------------------------------------------------
// MCPRegistry
// ---------------------------------------------------------------------------

export default function MCPRegistry() {
  const [logs, setLogs] = useState<McpToolLog[]>([])
  const [total, setTotal] = useState(0)
  const [rateLimitHits, setRateLimitHits] = useState<RateLimitHit[]>([])
  const [toolNames, setToolNames] = useState<string[]>([])
  const [loading, setLoading] = useState(false)

  // Filter state
  const [toolFilter, setToolFilter] = useState<string>('')
  const [fromDate, setFromDate] = useState<string>(getDefaultFrom())
  const [toDate, setToDate] = useState<string>(getDefaultTo())
  const [page, setPage] = useState(0)

  // ---------------------------------------------------------------------------
  // Fetch
  // ---------------------------------------------------------------------------

  const fetchLogs = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams({
        limit: String(PAGE_SIZE),
        offset: String(page * PAGE_SIZE),
      })
      if (toolFilter) params.set('tool_name', toolFilter)
      if (fromDate) params.set('from', new Date(fromDate).toISOString())
      if (toDate) {
        // Set the "to" time to end of day
        const to = new Date(toDate)
        to.setSeconds(59, 999)
        params.set('to', to.toISOString())
      }

      const res = await fetch(`/api/mcp/logs?${params.toString()}`)
      if (!res.ok) throw new Error('Failed to fetch MCP logs')

      const data = (await res.json()) as LogsResponse
      setLogs(data.logs ?? [])
      setTotal(data.total ?? 0)
      setRateLimitHits(data.rate_limit_hits ?? [])
      setToolNames(data.tool_names ?? [])
    } catch {
      toast.error('Could not load MCP logs. Please try again.')
    } finally {
      setLoading(false)
    }
  }, [toolFilter, fromDate, toDate, page])

  useEffect(() => {
    fetchLogs()
  }, [fetchLogs])

  // Reset page when filters change
  function applyFilters() {
    setPage(0)
    // fetchLogs will fire via the useEffect dependency on `page`
    // but since page might not change, force refetch
    fetchLogs()
  }

  // ---------------------------------------------------------------------------
  // Derived
  // ---------------------------------------------------------------------------

  const totalPages = Math.ceil(total / PAGE_SIZE)
  const hasLogs = logs.length > 0

  const successCount = logs.filter((l) => l.outcome === 'success').length
  const errorCount = logs.filter((l) => l.outcome === 'error').length
  const rateLimitedCount = logs.filter((l) => l.outcome === 'rate_limited').length
  const validationErrorCount = logs.filter((l) => l.outcome === 'validation_error').length

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  return (
    <div className="inventory-panel">
      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 12,
          padding: '12px 0 16px',
          borderBottom: '1px solid #e2e8f0',
          marginBottom: 16,
        }}
      >
        <div>
          <h2
            style={{
              fontSize: 14,
              fontWeight: 700,
              color: '#1a2332',
              margin: '0 0 2px',
            }}
          >
            MCP Tool Logs
          </h2>
          <p style={{ fontSize: 9, color: '#8994a2', margin: 0 }}>
            Audit log of all Model Context Protocol tool invocations
          </p>
        </div>
        <button
          type="button"
          onClick={() => fetchLogs()}
          disabled={loading}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            padding: '6px 12px',
            borderRadius: 4,
            border: '1px solid #e2e8f0',
            background: '#f9fafb',
            color: '#4b5563',
            fontSize: 10,
            fontWeight: 600,
            cursor: loading ? 'not-allowed' : 'pointer',
            opacity: loading ? 0.6 : 1,
          }}
        >
          <RefreshCw size={11} />
          Refresh
        </button>
      </div>

      {/* Outcome summary chips */}
      {hasLogs && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
          {[
            { label: 'Success', count: successCount, color: '#22c55e' },
            { label: 'Error', count: errorCount, color: '#ef4444' },
            { label: 'Rate limited', count: rateLimitedCount, color: '#f59e0b' },
            { label: 'Validation error', count: validationErrorCount, color: '#8b5cf6' },
          ].map(({ label, count, color }) =>
            count > 0 ? (
              <div
                key={label}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '5px 10px',
                  background: `${color}10`,
                  border: `1px solid ${color}30`,
                  borderRadius: 6,
                  fontSize: 9,
                  fontWeight: 600,
                  color,
                }}
              >
                <span
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    background: color,
                    display: 'inline-block',
                  }}
                />
                {count} {label}
              </div>
            ) : null
          )}
        </div>
      )}

      {/* Rate-limit summary */}
      <RateLimitSummary hits={rateLimitHits} />

      {/* Filters */}
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-end',
          gap: 10,
          flexWrap: 'wrap',
          padding: '12px 14px',
          background: '#f8fafc',
          border: '1px solid #e2e8f0',
          borderRadius: 6,
          marginBottom: 12,
        }}
      >
        <span
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 5,
            fontSize: 10,
            fontWeight: 700,
            color: '#374151',
            marginRight: 4,
          }}
        >
          <Filter size={11} />
          Filters
        </span>

        {/* Tool name filter */}
        <label
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 3,
            fontSize: 9,
            fontWeight: 600,
            color: '#374151',
          }}
        >
          Tool name
          <select
            value={toolFilter}
            onChange={(e) => setToolFilter(e.target.value)}
            style={{
              padding: '5px 8px',
              border: '1px solid #d1d5db',
              borderRadius: 4,
              fontSize: 10,
              color: '#1a2332',
              background: '#fff',
              minWidth: 160,
            }}
          >
            <option value="">All tools</option>
            {toolNames.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>

        {/* From date */}
        <label
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 3,
            fontSize: 9,
            fontWeight: 600,
            color: '#374151',
          }}
        >
          From
          <input
            type="datetime-local"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            style={{
              padding: '5px 8px',
              border: '1px solid #d1d5db',
              borderRadius: 4,
              fontSize: 10,
              color: '#1a2332',
              background: '#fff',
            }}
          />
        </label>

        {/* To date */}
        <label
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 3,
            fontSize: 9,
            fontWeight: 600,
            color: '#374151',
          }}
        >
          To
          <input
            type="datetime-local"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            style={{
              padding: '5px 8px',
              border: '1px solid #d1d5db',
              borderRadius: 4,
              fontSize: 10,
              color: '#1a2332',
              background: '#fff',
            }}
          />
        </label>

        <button
          type="button"
          onClick={applyFilters}
          disabled={loading}
          style={{
            padding: '6px 14px',
            borderRadius: 4,
            border: 'none',
            background: '#1a2332',
            color: '#fff',
            fontSize: 10,
            fontWeight: 600,
            cursor: loading ? 'not-allowed' : 'pointer',
            opacity: loading ? 0.6 : 1,
            alignSelf: 'flex-end',
          }}
        >
          Apply
        </button>

        {(toolFilter || fromDate !== getDefaultFrom() || toDate !== getDefaultTo()) && (
          <button
            type="button"
            onClick={() => {
              setToolFilter('')
              setFromDate(getDefaultFrom())
              setToDate(getDefaultTo())
              setPage(0)
            }}
            style={{
              padding: '6px 10px',
              borderRadius: 4,
              border: '1px solid #e2e8f0',
              background: '#fff',
              color: '#8994a2',
              fontSize: 10,
              fontWeight: 600,
              cursor: 'pointer',
              alignSelf: 'flex-end',
            }}
          >
            Clear
          </button>
        )}
      </div>

      {/* Table */}
      <div className="data-table">
        {/* Header */}
        <div
          className="data-row data-head"
          style={{
            gridTemplateColumns: '1.4fr 1fr 1fr 0.5fr 1.3fr',
          }}
        >
          <span>TOOL</span>
          <span>IDENTITY</span>
          <span>OUTCOME</span>
          <span>STATUS</span>
          <span>INVOKED AT</span>
        </div>

        {/* Loading state */}
        {loading && logs.length === 0 && (
          <div
            style={{
              padding: '28px 16px',
              textAlign: 'center',
              color: '#8994a2',
              fontSize: 9,
            }}
          >
            Loading…
          </div>
        )}

        {/* Empty state */}
        {!loading && logs.length === 0 && (
          <div
            style={{
              padding: '28px 16px',
              textAlign: 'center',
              color: '#8994a2',
              fontSize: 9,
            }}
          >
            No MCP tool invocations found for the selected filters.
          </div>
        )}

        {/* Rows */}
        {logs.map((log) => (
          <LogRow key={log.id} log={log} />
        ))}
      </div>

      {/* Footer — pagination + total */}
      <div
        className="table-foot"
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
      >
        <span style={{ fontSize: 9, color: '#8994a2' }}>
          {total.toLocaleString()} total invocation{total !== 1 ? 's' : ''}
          {toolFilter ? ` for "${toolFilter}"` : ''}
        </span>

        {totalPages > 1 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={page === 0 || loading}
              style={{
                padding: '4px 10px',
                borderRadius: 4,
                border: '1px solid #e2e8f0',
                background: '#fff',
                fontSize: 9,
                fontWeight: 600,
                color: '#374151',
                cursor: page === 0 || loading ? 'not-allowed' : 'pointer',
                opacity: page === 0 || loading ? 0.4 : 1,
              }}
            >
              ← Prev
            </button>
            <span style={{ fontSize: 9, color: '#8994a2' }}>
              Page {page + 1} of {totalPages}
            </span>
            <button
              type="button"
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              disabled={page >= totalPages - 1 || loading}
              style={{
                padding: '4px 10px',
                borderRadius: 4,
                border: '1px solid #e2e8f0',
                background: '#fff',
                fontSize: 9,
                fontWeight: 600,
                color: '#374151',
                cursor: page >= totalPages - 1 || loading ? 'not-allowed' : 'pointer',
                opacity: page >= totalPages - 1 || loading ? 0.4 : 1,
              }}
            >
              Next →
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
