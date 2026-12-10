'use client'

/**
 * AnalyticsDashboard
 *
 * Admin analytics module showing key commercial metrics, channel attribution
 * placeholder, weekly enquiry volume, and date range selector.
 *
 * Data source: GET /api/analytics?summary=true
 * Refresh:     POST /api/analytics/refresh
 *
 * Requirements: 16.1, 16.2, 16.3, 16.5
 */

import { useCallback, useEffect, useState } from 'react'
import { RefreshCw, BarChart3, TrendingUp, FileText, ShoppingCart, Users, AlertCircle } from 'lucide-react'
import { toast } from 'sonner'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface AnalyticsSummary {
  inventory: { total_units: number; total_skus: number; low_stock_count: number }
  enquiries: { total: number; new_count: number; this_week: number; daily_counts?: { date: string; count: number }[] }
  quotations: { pending: number; total_created: number }
  orders: { active: number; this_week: number; total: number; total_value_ngn: number; avg_size_units: number }
  content: { published: number; scheduled: number }
  last_refreshed_at?: string
}

type DatePreset = '7d' | '28d' | '90d'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function isStale(isoDate: string | undefined): boolean {
  if (!isoDate) return false
  const ms = Date.now() - new Date(isoDate).getTime()
  return ms > 24 * 60 * 60 * 1000
}

function formatTimestamp(isoDate: string | undefined): string {
  if (!isoDate) return '—'
  try {
    return new Date(isoDate).toLocaleString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return isoDate
  }
}

// ---------------------------------------------------------------------------
// MetricCard
// ---------------------------------------------------------------------------

interface MetricCardProps {
  label: string
  value: string | number
  subtitle?: string
  icon: React.ReactNode
  accentColor: string
  na?: boolean
}

function MetricCard({ label, value, subtitle, icon, accentColor, na }: MetricCardProps) {
  return (
    <div
      style={{
        flex: '1 1 180px',
        padding: '14px 16px',
        background: '#fff',
        border: '1px solid #e2e8f0',
        borderRadius: 6,
        borderTop: `3px solid ${na ? '#e2e8f0' : accentColor}`,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          marginBottom: 8,
        }}
      >
        <span style={{ color: na ? '#c4cdd6' : accentColor, display: 'flex' }}>{icon}</span>
        <span style={{ fontSize: 9, color: '#8994a2', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.03em' }}>
          {label}
        </span>
      </div>
      <div
        style={{
          fontSize: na ? 11 : 20,
          fontWeight: 700,
          color: na ? '#c4cdd6' : '#1a2332',
          lineHeight: 1.2,
          marginBottom: subtitle ? 4 : 0,
        }}
      >
        {value}
      </div>
      {subtitle && (
        <div style={{ fontSize: 9, color: '#8994a2', marginTop: 2 }}>
          {subtitle}
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// DatePresetBar
// ---------------------------------------------------------------------------

function DatePresetBar({
  active,
  onChange,
}: {
  active: DatePreset
  onChange: (preset: DatePreset) => void
}) {
  const presets: { key: DatePreset; label: string }[] = [
    { key: '7d', label: 'Last 7 days' },
    { key: '28d', label: 'Last 28 days' },
    { key: '90d', label: 'Last 90 days' },
  ]

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      {presets.map((p) => (
        <button
          key={p.key}
          type="button"
          onClick={() => onChange(p.key)}
          style={{
            padding: '4px 10px',
            borderRadius: 4,
            border: `1px solid ${active === p.key ? '#1a2332' : '#e2e8f0'}`,
            background: active === p.key ? '#1a2332' : '#f9fafb',
            color: active === p.key ? '#fff' : '#4b5563',
            fontSize: 10,
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          {p.label}
        </button>
      ))}
      <span style={{ fontSize: 9, color: '#8994a2', marginLeft: 4 }}>
        (Date filtering coming soon)
      </span>
    </div>
  )
}

// ---------------------------------------------------------------------------
// WeeklyEnquiryChart — 7-day horizontal bar chart
// ---------------------------------------------------------------------------

function WeeklyEnquiryChart({ dailyCounts }: { dailyCounts: { date: string; count: number }[] }) {
  const max = Math.max(...dailyCounts.map((d) => d.count), 1)

  function shortDay(isoDate: string): string {
    try {
      return new Date(isoDate).toLocaleDateString('en-GB', { weekday: 'short' })
    } catch {
      return isoDate.slice(5)
    }
  }

  return (
    <div
      style={{
        padding: '14px 16px',
        background: '#fff',
        border: '1px solid #e2e8f0',
        borderRadius: 6,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          marginBottom: 12,
        }}
      >
        <span style={{ color: '#3b82f6', display: 'flex' }}>
          <TrendingUp size={13} />
        </span>
        <span style={{ fontSize: 11, fontWeight: 700, color: '#1a2332' }}>
          Enquiry Volume — Last 7 Days
        </span>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {dailyCounts.map(({ date, count }) => {
          const pct = (count / max) * 100
          return (
            <div key={date} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ fontSize: 9, color: '#8994a2', width: 32, flexShrink: 0, textAlign: 'right' }}>
                {shortDay(date)}
              </span>
              <div
                style={{
                  flex: 1,
                  height: 16,
                  background: '#f1f5f9',
                  borderRadius: 4,
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    height: '100%',
                    width: `${pct}%`,
                    background: '#3b82f6',
                    borderRadius: 4,
                    minWidth: count > 0 ? 4 : 0,
                    transition: 'width 0.4s ease',
                  }}
                />
              </div>
              <span
                style={{
                  fontSize: 10,
                  fontWeight: 700,
                  color: count > 0 ? '#1a2332' : '#c4cdd6',
                  width: 24,
                  textAlign: 'right',
                  flexShrink: 0,
                }}
              >
                {count}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// ChannelAttributionPanel
// ---------------------------------------------------------------------------

function ChannelAttributionPanel() {
  return (
    <div
      style={{
        padding: '14px 16px',
        background: '#f8fafc',
        border: '1px solid #e2e8f0',
        borderRadius: 6,
        display: 'flex',
        gap: 12,
        alignItems: 'flex-start',
      }}
    >
      <span style={{ color: '#3b82f6', display: 'flex', flexShrink: 0, marginTop: 1 }}>
        <BarChart3 size={16} />
      </span>
      <div>
        <div style={{ fontSize: 11, fontWeight: 700, color: '#1a2332', marginBottom: 4 }}>
          Channel Attribution
        </div>
        <div style={{ fontSize: 10, color: '#8994a2', lineHeight: 1.5 }}>
          GA4 channel attribution data is sourced from the connected GTM/GA4 account.
          Configure the Google Analytics Data API credentials to populate this panel.
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// StalenessBar
// ---------------------------------------------------------------------------

function StalenessBar({
  refreshing,
  onRefresh,
}: {
  refreshing: boolean
  onRefresh: () => void
}) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        padding: '8px 14px',
        background: '#fffbeb',
        border: '1px solid #fcd34d',
        borderRadius: 6,
        fontSize: 10,
        color: '#92400e',
        fontWeight: 500,
      }}
    >
      <AlertCircle size={13} style={{ flexShrink: 0 }} />
      <span style={{ flex: 1 }}>
        ⚠️ Analytics data is more than 24 hours old.
      </span>
      <button
        type="button"
        onClick={onRefresh}
        disabled={refreshing}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 4,
          padding: '4px 10px',
          borderRadius: 4,
          border: 'none',
          background: refreshing ? '#d1fae5' : '#1a2332',
          color: refreshing ? '#065f46' : '#fff',
          fontSize: 9,
          fontWeight: 600,
          cursor: refreshing ? 'not-allowed' : 'pointer',
          opacity: refreshing ? 0.8 : 1,
          flexShrink: 0,
        }}
      >
        <RefreshCw size={10} />
        {refreshing ? 'Refreshing…' : 'Refresh now'}
      </button>
    </div>
  )
}

// ---------------------------------------------------------------------------
// AnalyticsDashboard
// ---------------------------------------------------------------------------

export default function AnalyticsDashboard() {
  const [data, setData] = useState<AnalyticsSummary | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [datePreset, setDatePreset] = useState<DatePreset>('7d')

  // ---------------------------------------------------------------------------
  // Fetch summary
  // ---------------------------------------------------------------------------

  const fetchSummary = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch('/api/analytics?summary=true')
      if (!res.ok) {
        const body = await res.json().catch(() => ({})) as { error?: string }
        throw new Error(body.error ?? `HTTP ${res.status}`)
      }
      const json = await res.json() as AnalyticsSummary
      setData(json)
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error'
      setError(message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchSummary()
  }, [fetchSummary])

  // ---------------------------------------------------------------------------
  // Manual refresh
  // ---------------------------------------------------------------------------

  async function handleRefresh() {
    if (refreshing) return
    setRefreshing(true)
    try {
      const res = await fetch('/api/analytics/refresh', { method: 'POST' })
      if (!res.ok) {
        const body = await res.json().catch(() => ({})) as { error?: string }
        toast.error(body.error ?? 'Refresh failed')
        return
      }
      await fetchSummary()
      toast.success('Analytics refreshed')
    } catch {
      toast.error('Network error — please try again')
    } finally {
      setRefreshing(false)
    }
  }

  // ---------------------------------------------------------------------------
  // Loading state
  // ---------------------------------------------------------------------------

  if (loading) {
    return (
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 12,
          padding: '60px 0',
          color: '#8994a2',
        }}
      >
        <RefreshCw size={20} style={{ animation: 'spin 1s linear infinite' }} />
        <span style={{ fontSize: 11 }}>Loading analytics…</span>
        <style>{`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
      </div>
    )
  }

  // ---------------------------------------------------------------------------
  // Error state
  // ---------------------------------------------------------------------------

  if (error) {
    return (
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
          padding: '20px 0',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '12px 16px',
            background: '#fff5f5',
            border: '1px solid #fca5a5',
            borderRadius: 6,
            fontSize: 10,
            color: '#b91c1c',
          }}
        >
          <AlertCircle size={14} style={{ flexShrink: 0 }} />
          <span style={{ flex: 1 }}>
            Failed to load analytics data: {error}
          </span>
          <button
            type="button"
            onClick={fetchSummary}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              padding: '5px 12px',
              borderRadius: 4,
              border: 'none',
              background: '#1a2332',
              color: '#fff',
              fontSize: 10,
              fontWeight: 600,
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <RefreshCw size={11} />
            Retry
          </button>
        </div>
      </div>
    )
  }

  if (!data) return null

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  const stale = isStale(data.last_refreshed_at)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>

      {/* ── Header ──────────────────────────────────────────────────── */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 12,
          paddingBottom: 16,
          borderBottom: '1px solid #e2e8f0',
        }}
      >
        <div>
          <h2 style={{ fontSize: 14, fontWeight: 700, color: '#1a2332', margin: '0 0 2px' }}>
            Analytics
          </h2>
          <p style={{ fontSize: 9, color: '#8994a2', margin: 0 }}>
            Commercial performance across the acquisition journey
            {data.last_refreshed_at && (
              <> · Last refreshed {formatTimestamp(data.last_refreshed_at)}</>
            )}
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <button
            type="button"
            onClick={fetchSummary}
            disabled={loading || refreshing}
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
              cursor: loading || refreshing ? 'not-allowed' : 'pointer',
              opacity: loading || refreshing ? 0.6 : 1,
            }}
          >
            <RefreshCw size={11} />
            Refresh
          </button>
        </div>
      </div>

      {/* ── Staleness banner ─────────────────────────────────────────── */}
      {stale && (
        <StalenessBar refreshing={refreshing} onRefresh={handleRefresh} />
      )}

      {/* ── Date range selector ──────────────────────────────────────── */}
      <DatePresetBar active={datePreset} onChange={setDatePreset} />

      {/* ── Key metrics cards ─────────────────────────────────────────── */}
      <div>
        <div style={{ fontSize: 10, fontWeight: 700, color: '#1a2332', marginBottom: 10 }}>
          Key Metrics
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
          <MetricCard
            label="Total Enquiries"
            value={data.enquiries.total.toLocaleString()}
            subtitle={`${data.enquiries.new_count} new · ${data.enquiries.this_week} this week`}
            icon={<Users size={13} />}
            accentColor="#3b82f6"
          />
          <MetricCard
            label="Enquiry → Quotation Rate"
            value={
              data.enquiries.total > 0 && data.quotations.total_created > 0
                ? `${((data.quotations.total_created / data.enquiries.total) * 100).toFixed(1)}%`
                : '—'
            }
            subtitle={
              data.enquiries.total > 0
                ? `${data.quotations.total_created} quotations from ${data.enquiries.total} enquiries`
                : 'No enquiries yet'
            }
            icon={<TrendingUp size={13} />}
            accentColor="#8b5cf6"
            na={data.enquiries.total === 0}
          />
          <MetricCard
            label="Quotation → Order Rate"
            value={
              data.quotations.total_created > 0
                ? `${((data.orders.total / data.quotations.total_created) * 100).toFixed(1)}%`
                : '—'
            }
            subtitle={
              data.quotations.total_created > 0
                ? `${data.orders.total} orders from ${data.quotations.total_created} quotations`
                : 'No quotations yet'
            }
            icon={<TrendingUp size={13} />}
            accentColor="#22c55e"
            na={data.quotations.total_created === 0}
          />
          <MetricCard
            label="Total Order Value (NGN)"
            value={
              data.orders.total > 0
                ? `₦${data.orders.total_value_ngn.toLocaleString()}`
                : '—'
            }
            subtitle={
              data.orders.total > 0
                ? `${data.orders.total} non-cancelled orders`
                : 'No confirmed orders yet'
            }
            icon={<ShoppingCart size={13} />}
            accentColor="#f59e0b"
            na={data.orders.total === 0}
          />
          <MetricCard
            label="Avg Order Size (units)"
            value={
              data.orders.total > 0
                ? data.orders.avg_size_units.toFixed(1)
                : '—'
            }
            subtitle="units per order"
            icon={<ShoppingCart size={13} />}
            accentColor="#ef4444"
            na={data.orders.total === 0}
          />
          <MetricCard
            label="Published Articles"
            value={data.content.published.toLocaleString()}
            subtitle={`${data.content.scheduled} scheduled`}
            icon={<FileText size={13} />}
            accentColor="#22c55e"
          />
        </div>
      </div>

      {/* ── Pipeline snapshot row ────────────────────────────────────── */}
      <div>
        <div style={{ fontSize: 10, fontWeight: 700, color: '#1a2332', marginBottom: 10 }}>
          Pipeline Snapshot
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
          {[
            { label: 'Active Orders', value: data.orders.active, sub: `${data.orders.this_week} this week`, color: '#3b82f6' },
            { label: 'Pending Quotations', value: data.quotations.pending, sub: 'Draft / Pending / Sent', color: '#8b5cf6' },
            { label: 'Total SKUs (active)', value: data.inventory.total_skus, sub: `${data.inventory.total_units.toLocaleString()} units · ${data.inventory.low_stock_count} low stock`, color: '#f59e0b' },
          ].map((s) => (
            <div
              key={s.label}
              style={{
                flex: '1 1 180px',
                padding: '14px 16px',
                background: '#fff',
                border: '1px solid #e2e8f0',
                borderRadius: 6,
                borderTop: `3px solid ${s.color}`,
              }}
            >
              <div style={{ fontSize: 9, color: '#8994a2', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.03em', marginBottom: 8 }}>
                {s.label}
              </div>
              <div style={{ fontSize: 20, fontWeight: 700, color: '#1a2332', marginBottom: 4 }}>
                {s.value.toLocaleString()}
              </div>
              <div style={{ fontSize: 9, color: '#8994a2' }}>{s.sub}</div>
            </div>
          ))}
        </div>
      </div>

      {/* ── Enquiry volume chart ─────────────────────────────────────── */}
      <WeeklyEnquiryChart dailyCounts={data.enquiries.daily_counts ?? []} />

      {/* ── Channel attribution ──────────────────────────────────────── */}
      <ChannelAttributionPanel />

    </div>
  )
}
