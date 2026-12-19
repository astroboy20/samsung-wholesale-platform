'use client'

/**
 * SEOCentre
 *
 * Three-panel admin module for organic search performance, topic gaps, and
 * per-article on-page SEO health.
 *
 * Panels:
 *   1. GSC Metrics — impressions, clicks, avg position, CTR for a date range
 *   2. Topic Gaps — keywords with high impressions but no matching article
 *   3. Article Health Scores — per-article SEO health with failing checks
 *      highlighted for below-threshold articles
 *
 * Data sources:
 *   GET /api/analytics?type=seo&startDate=...&endDate=...
 *   GET /api/seo/health?threshold=0.8
 *
 * Requirements: 10.1–10.4
 */

import { useCallback, useEffect, useState } from 'react'
import {
  RefreshCw,
  TrendingUp,
  Search,
  AlertTriangle,
  CheckCircle,
  XCircle,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FileText,
} from 'lucide-react'
import { toast } from 'sonner'

// ---------------------------------------------------------------------------
// Skeleton helpers
// ---------------------------------------------------------------------------

const SHIMMER: React.CSSProperties = {
  background: 'linear-gradient(90deg,#eef1f5 25%,#e2e6ec 50%,#eef1f5 75%)',
  backgroundSize: '200% 100%',
  animation: 'skeleton-shimmer 1.4s ease-in-out infinite',
  borderRadius: 4,
}

function SkeletonRow({ cols = 5 }: { cols?: number }) {
  const widths = [220, 80, 60, 70, 60]
  return (
    <tr aria-hidden>
      {Array.from({ length: cols }).map((_, i) => (
        <td key={i} style={{ padding: '10px 10px', borderBottom: '1px solid #f1f5f9' }}>
          <div style={{ ...SHIMMER, height: 9, width: widths[i] ?? 60 }} />
        </td>
      ))}
    </tr>
  )
}

function SkeletonTable({ rows = 6, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <tbody>
          {Array.from({ length: rows }).map((_, i) => (
            <SkeletonRow key={i} cols={cols} />
          ))}
        </tbody>
      </table>
    </div>
  )
}

function SkeletonStatStrip() {
  return (
    <div className="seo-stat-strip">
      {[160, 120, 90, 100, 130, 110].map((w, i) => (
        <div key={i} className="seo-stat-card" style={{ borderTop: '3px solid #e2e8f0' }}>
          <div style={{ ...SHIMMER, height: 9, width: 80, marginBottom: 8 }} />
          <div style={{ ...SHIMMER, height: 18, width: w }} />
        </div>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface GscRow {
  keyword: string
  impressions: number
  clicks: number
  position: number
  ctr: number
}

interface GscData {
  rows: GscRow[]
  topicGaps: GscRow[]
  dateRange: { startDate: string; endDate: string }
  error?: string
}

interface SeoCheckResult {
  name: string
  label: string
  passed: boolean
  details: string
}

interface SeoReport {
  passingChecks: number
  totalChecks: number
  score: number
  checks: SeoCheckResult[]
}

interface ArticleHealth {
  _id: string
  title: string
  slug: string
  primaryKeyword: string | null
  publishedAt: string | null
  report: SeoReport
}

interface HealthData {
  total: number
  threshold: number
  failingCount: number
  passingCount: number
  failingArticles: ArticleHealth[]
  passingArticles: ArticleHealth[]
}

// ---------------------------------------------------------------------------
// Content performance types
// ---------------------------------------------------------------------------

interface ArticlePerformance {
  _id: string
  title: string
  slug: string
  primaryKeyword: string | null
  publishedAt: string | null
  total_impressions: number
  total_clicks: number
  avg_position: number | null
}

interface ContentPerformanceData {
  articles: ArticlePerformance[]
  dateRange: { startDate: string; endDate: string }
  error?: string
}

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

function isoDateString(date: Date): string {
  return date.toISOString().slice(0, 10)
}

function defaultDateRange(): { startDate: string; endDate: string } {
  const end = new Date()
  end.setDate(end.getDate() - 1)
  const start = new Date()
  start.setDate(start.getDate() - 28)
  return { startDate: isoDateString(start), endDate: isoDateString(end) }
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

function formatCtr(ctr: number): string {
  return `${(ctr * 100).toFixed(1)}%`
}

function formatPosition(pos: number): string {
  return pos.toFixed(1)
}

function formatScore(score: number): string {
  return `${Math.round(score * 100)}%`
}

// ---------------------------------------------------------------------------
// Score pill
// ---------------------------------------------------------------------------

function ScorePill({ score, failing }: { score: number; failing: boolean }) {
  const pct = Math.round(score * 100)
  const color = failing ? '#ef4444' : pct >= 80 ? '#22c55e' : '#f59e0b'
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        fontSize: 10,
        fontWeight: 700,
        color,
        background: `${color}14`,
        borderRadius: 4,
        padding: '2px 8px',
      }}
    >
      {pct}%
    </span>
  )
}

// ---------------------------------------------------------------------------
// Section header
// ---------------------------------------------------------------------------

function SectionHeader({
  icon,
  title,
  subtitle,
  accentColor,
}: {
  icon: React.ReactNode
  title: string
  subtitle?: string
  accentColor: string
}) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        padding: '10px 14px',
        background: '#f8fafc',
        borderRadius: '6px 6px 0 0',
        borderBottom: `2px solid ${accentColor}`,
        marginBottom: 0,
      }}
    >
      <span style={{ color: accentColor, display: 'flex' }}>{icon}</span>
      <div>
        <div style={{ fontSize: 11, fontWeight: 700, color: '#1a2332' }}>{title}</div>
        {subtitle && (
          <div style={{ fontSize: 9, color: '#8994a2', marginTop: 1 }}>{subtitle}</div>
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// GSC metrics table
// ---------------------------------------------------------------------------

function GscMetricsTable({ rows }: { rows: GscRow[] }) {
  const [sortKey, setSortKey] = useState<keyof GscRow>('impressions')
  const [sortAsc, setSortAsc] = useState(false)

  const sorted = [...rows].sort((a, b) => {
    const av = a[sortKey]
    const bv = b[sortKey]
    if (typeof av === 'number' && typeof bv === 'number') {
      return sortAsc ? av - bv : bv - av
    }
    return sortAsc
      ? String(av).localeCompare(String(bv))
      : String(bv).localeCompare(String(av))
  })

  function toggleSort(key: keyof GscRow) {
    if (sortKey === key) {
      setSortAsc((v) => !v)
    } else {
      setSortKey(key)
      setSortAsc(false)
    }
  }

  const headerStyle: React.CSSProperties = {
    padding: '7px 10px',
    fontSize: 9,
    fontWeight: 700,
    color: '#8994a2',
    textAlign: 'left',
    background: '#f8fafc',
    cursor: 'pointer',
    userSelect: 'none',
    whiteSpace: 'nowrap',
  }

  const cellStyle: React.CSSProperties = {
    padding: '7px 10px',
    fontSize: 10,
    color: '#1a2332',
    borderBottom: '1px solid #f1f5f9',
  }

  const numCellStyle: React.CSSProperties = {
    ...cellStyle,
    textAlign: 'right',
    fontVariantNumeric: 'tabular-nums',
  }

  function SortIcon({ col }: { col: keyof GscRow }) {
    if (sortKey !== col) return null
    return sortAsc ? <ChevronUp size={10} style={{ display: 'inline' }} /> : <ChevronDown size={10} style={{ display: 'inline' }} />
  }

  if (rows.length === 0) {
    return (
      <div style={{ padding: '24px', textAlign: 'center', color: '#8994a2', fontSize: 10 }}>
        No GSC data available for this date range
      </div>
    )
  }

  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 10 }}>
        <thead>
          <tr>
            <th style={headerStyle} onClick={() => toggleSort('keyword')}>
              Keyword <SortIcon col="keyword" />
            </th>
            <th style={{ ...headerStyle, textAlign: 'right' }} onClick={() => toggleSort('impressions')}>
              Impressions <SortIcon col="impressions" />
            </th>
            <th style={{ ...headerStyle, textAlign: 'right' }} onClick={() => toggleSort('clicks')}>
              Clicks <SortIcon col="clicks" />
            </th>
            <th style={{ ...headerStyle, textAlign: 'right' }} onClick={() => toggleSort('position')}>
              Avg Position <SortIcon col="position" />
            </th>
            <th style={{ ...headerStyle, textAlign: 'right' }} onClick={() => toggleSort('ctr')}>
              CTR <SortIcon col="ctr" />
            </th>
          </tr>
        </thead>
        <tbody>
          {sorted.slice(0, 100).map((row) => (
            <tr key={row.keyword} style={{ background: '#fff' }}>
              <td style={cellStyle}>{row.keyword}</td>
              <td style={numCellStyle}>{row.impressions.toLocaleString()}</td>
              <td style={numCellStyle}>{row.clicks.toLocaleString()}</td>
              <td style={numCellStyle}>{formatPosition(row.position)}</td>
              <td style={numCellStyle}>{formatCtr(row.ctr)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > 100 && (
        <div style={{ padding: '8px 10px', fontSize: 9, color: '#8994a2' }}>
          Showing top 100 of {rows.length} keywords
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Topic gaps panel
// ---------------------------------------------------------------------------

function TopicGapsPanel({
  gaps,
  onCreateArticle,
}: {
  gaps: GscRow[]
  onCreateArticle: (keyword: string) => void
}) {
  if (gaps.length === 0) {
    return (
      <div style={{ padding: '24px', textAlign: 'center', color: '#8994a2', fontSize: 10 }}>
        No topic gaps detected — all high-impression keywords have matching articles
      </div>
    )
  }

  const cellStyle: React.CSSProperties = {
    padding: '8px 10px',
    fontSize: 10,
    color: '#1a2332',
    borderBottom: '1px solid #f1f5f9',
    verticalAlign: 'middle',
  }

  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr>
            <th style={{ ...cellStyle, fontWeight: 700, fontSize: 9, color: '#8994a2', background: '#f8fafc' }}>
              Keyword
            </th>
            <th style={{ ...cellStyle, fontWeight: 700, fontSize: 9, color: '#8994a2', background: '#f8fafc', textAlign: 'right' }}>
              Impressions
            </th>
            <th style={{ ...cellStyle, fontWeight: 700, fontSize: 9, color: '#8994a2', background: '#f8fafc', textAlign: 'right' }}>
              Avg Position
            </th>
            <th style={{ ...cellStyle, background: '#f8fafc' }} />
          </tr>
        </thead>
        <tbody>
          {gaps.map((gap) => (
            <tr key={gap.keyword} style={{ background: '#fff' }}>
              <td style={{ ...cellStyle, fontWeight: 500 }}>{gap.keyword}</td>
              <td style={{ ...cellStyle, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                {gap.impressions.toLocaleString()}
              </td>
              <td style={{ ...cellStyle, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                {formatPosition(gap.position)}
              </td>
              <td style={{ ...cellStyle, textAlign: 'right' }}>
                <button
                  type="button"
                  onClick={() => onCreateArticle(gap.keyword)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    padding: '4px 10px',
                    borderRadius: 4,
                    border: 'none',
                    background: '#1a2332',
                    color: '#fff',
                    fontSize: 9,
                    fontWeight: 600,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <ExternalLink size={10} />
                  Create article
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Article health row (expandable)
// ---------------------------------------------------------------------------

function ArticleHealthRow({
  article,
  failing,
}: {
  article: ArticleHealth
  failing: boolean
}) {
  const [expanded, setExpanded] = useState(failing)

  const { report } = article
  const failingChecks = report.checks.filter((c) => !c.passed)

  return (
    <div
      style={{
        borderBottom: '1px solid #f1f5f9',
        background: failing ? '#fff5f5' : '#fff',
      }}
    >
      {/* Summary row */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          padding: '10px 14px',
          cursor: 'pointer',
        }}
        onClick={() => setExpanded((v) => !v)}
      >
        <div style={{ flex: 1, minWidth: 0 }}>
          <div
            style={{
              fontSize: 11,
              fontWeight: 600,
              color: '#1a2332',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {article.title}
          </div>
          {article.primaryKeyword && (
            <div style={{ fontSize: 9, color: '#8994a2', marginTop: 2 }}>
              🔑 {article.primaryKeyword}
            </div>
          )}
        </div>
        <ScorePill score={report.score} failing={failing} />
        <span style={{ color: '#8994a2' }}>
          {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
        </span>
      </div>

      {/* Expanded check details */}
      {expanded && (
        <div
          style={{
            padding: '0 14px 12px 14px',
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
          }}
        >
          {report.checks.map((check) => (
            <div
              key={check.name}
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 8,
                fontSize: 10,
                color: check.passed ? '#22c55e' : '#ef4444',
              }}
            >
              <span style={{ flexShrink: 0, marginTop: 1 }}>
                {check.passed ? (
                  <CheckCircle size={12} />
                ) : (
                  <XCircle size={12} />
                )}
              </span>
              <span>
                <strong style={{ fontWeight: 600 }}>{check.label}</strong>
                <span style={{ color: '#6b7280', fontWeight: 400 }}>
                  {' '}— {check.details}
                </span>
              </span>
            </div>
          ))}
          {failing && failingChecks.length > 0 && (
            <div
              style={{
                marginTop: 6,
                padding: '6px 10px',
                background: '#fef2f2',
                borderRadius: 4,
                fontSize: 9,
                color: '#b91c1c',
                fontWeight: 600,
              }}
            >
              {failingChecks.length} check{failingChecks.length === 1 ? '' : 's'} failing — fix these to improve search visibility
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Article health scores table
// ---------------------------------------------------------------------------

function ArticleHealthTable({
  failingArticles,
  passingArticles,
  threshold,
}: {
  failingArticles: ArticleHealth[]
  passingArticles: ArticleHealth[]
  threshold: number
}) {
  const [showPassing, setShowPassing] = useState(false)

  if (failingArticles.length === 0 && passingArticles.length === 0) {
    return (
      <div style={{ padding: '24px', textAlign: 'center', color: '#8994a2', fontSize: 10 }}>
        No published articles found in Sanity
      </div>
    )
  }

  return (
    <div>
      {/* Failing articles section */}
      {failingArticles.length > 0 ? (
        <>
          <div
            style={{
              padding: '8px 14px',
              fontSize: 9,
              fontWeight: 700,
              color: '#ef4444',
              background: '#fff5f5',
              borderBottom: '1px solid #fca5a5',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <AlertTriangle size={11} />
            {failingArticles.length} article{failingArticles.length === 1 ? '' : 's'} below {formatScore(threshold)} threshold
          </div>
          {failingArticles.map((a) => (
            <ArticleHealthRow key={a._id} article={a} failing />
          ))}
        </>
      ) : (
        <div
          style={{
            padding: '10px 14px',
            fontSize: 10,
            color: '#22c55e',
            display: 'flex',
            alignItems: 'center',
            gap: 6,
          }}
        >
          <CheckCircle size={13} />
          All articles meet the {formatScore(threshold)} health threshold
        </div>
      )}

      {/* Passing articles toggle */}
      {passingArticles.length > 0 && (
        <>
          <button
            type="button"
            onClick={() => setShowPassing((v) => !v)}
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              padding: '8px 14px',
              background: '#f8fafc',
              border: 'none',
              borderTop: '1px solid #e2e8f0',
              cursor: 'pointer',
              fontSize: 9,
              fontWeight: 600,
              color: '#4b5563',
            }}
          >
            {showPassing ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
            {passingArticles.length} passing article{passingArticles.length === 1 ? '' : 's'}
          </button>
          {showPassing &&
            passingArticles.map((a) => (
              <ArticleHealthRow key={a._id} article={a} failing={false} />
            ))}
        </>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Content performance table
// ---------------------------------------------------------------------------

function ContentPerformanceTable({
  data,
  loading,
}: {
  data: ContentPerformanceData | null
  loading: boolean
}) {
  if (loading) {
    return <SkeletonTable rows={6} cols={6} />
  }

  if (data?.error) {
    return (
      <div style={{ padding: '20px 16px', fontSize: 10, color: '#8994a2', textAlign: 'center' }}>
        GSC data not available. Configure GSC credentials to see per-article performance.
      </div>
    )
  }

  const articles = data?.articles ?? []

  if (articles.length === 0) {
    return (
      <div style={{ padding: '20px 16px', fontSize: 10, color: '#8994a2', textAlign: 'center' }}>
        GSC data not available. Configure GSC credentials to see per-article performance.
      </div>
    )
  }

  const headerStyle: React.CSSProperties = {
    padding: '7px 10px',
    fontSize: 9,
    fontWeight: 700,
    color: '#8994a2',
    textAlign: 'left',
    background: '#f8fafc',
    whiteSpace: 'nowrap',
  }

  const cellStyle: React.CSSProperties = {
    padding: '8px 10px',
    fontSize: 10,
    color: '#1a2332',
    borderBottom: '1px solid #f1f5f9',
    verticalAlign: 'middle',
  }

  const numCellStyle: React.CSSProperties = {
    ...cellStyle,
    textAlign: 'right',
    fontVariantNumeric: 'tabular-nums',
  }

  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 10 }}>
        <thead>
          <tr>
            <th style={headerStyle}>Article</th>
            <th style={headerStyle}>Primary Keyword</th>
            <th style={{ ...headerStyle, textAlign: 'right' }}>Impressions</th>
            <th style={{ ...headerStyle, textAlign: 'right' }}>Clicks</th>
            <th style={{ ...headerStyle, textAlign: 'right' }}>Avg Position</th>
            <th style={headerStyle}>Published</th>
          </tr>
        </thead>
        <tbody>
          {articles.map((article) => (
            <tr key={article._id} style={{ background: '#fff' }}>
              <td style={{ ...cellStyle, maxWidth: 260 }}>
                <a
                  href={`/blog/${article.slug}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    color: '#1a2332',
                    textDecoration: 'none',
                    fontWeight: 600,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    display: 'block',
                    maxWidth: 240,
                  }}
                  title={article.title}
                >
                  {article.title}
                </a>
              </td>
              <td style={{ ...cellStyle, color: '#8994a2' }}>
                {article.primaryKeyword ?? '—'}
              </td>
              <td style={numCellStyle}>
                {article.total_impressions > 0
                  ? article.total_impressions.toLocaleString()
                  : <span style={{ color: '#c4cdd6' }}>—</span>}
              </td>
              <td style={numCellStyle}>
                {article.total_clicks > 0
                  ? article.total_clicks.toLocaleString()
                  : <span style={{ color: '#c4cdd6' }}>—</span>}
              </td>
              <td style={numCellStyle}>
                {article.avg_position != null
                  ? article.avg_position.toFixed(1)
                  : <span style={{ color: '#c4cdd6' }}>—</span>}
              </td>
              <td style={{ ...cellStyle, color: '#8994a2', whiteSpace: 'nowrap' }}>
                {article.publishedAt
                  ? new Date(article.publishedAt).toLocaleDateString('en-GB', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                    })
                  : '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Date range picker
// ---------------------------------------------------------------------------

const DATE_INPUT_STYLE: React.CSSProperties = {
  display: 'block',
  width: 130,
  height: 32,
  padding: '0 8px',
  borderRadius: 4,
  border: '1px solid #e2e8f0',
  fontSize: 10,
  color: '#1a2332',
  background: '#fff',
  lineHeight: '30px',
  flexShrink: 0,
}

function DateRangePicker({
  startDate,
  endDate,
  onChange,
}: {
  startDate: string
  endDate: string
  onChange: (start: string, end: string) => void
}) {
  const presets = [
    { label: 'Last 7 days',  days: 7 },
    { label: 'Last 28 days', days: 28 },
    { label: 'Last 90 days', days: 90 },
  ]

  function applyPreset(days: number) {
    const end = new Date()
    end.setDate(end.getDate() - 1)
    const start = new Date()
    start.setDate(start.getDate() - days)
    onChange(isoDateString(start), isoDateString(end))
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-start' }}>
      {/* Preset buttons */}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {presets.map((p) => (
          <button
            key={p.days}
            type="button"
            onClick={() => applyPreset(p.days)}
            style={{
              height: 30,
              padding: '0 12px',
              borderRadius: 4,
              border: '1px solid #e2e8f0',
              background: '#f9fafb',
              color: '#4b5563',
              fontSize: 10,
              fontWeight: 600,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              flexShrink: 0,
            }}
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* Date inputs — compact, fixed height, inline */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ fontSize: 9, fontWeight: 600, color: '#8994a2', whiteSpace: 'nowrap' }}>From</span>
          <input
            type="date"
            value={startDate}
            max={endDate}
            onChange={(e) => onChange(e.target.value, endDate)}
            style={DATE_INPUT_STYLE}
          />
        </label>
        <span style={{ fontSize: 10, color: '#8994a2', flexShrink: 0 }}>→</span>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ fontSize: 9, fontWeight: 600, color: '#8994a2', whiteSpace: 'nowrap' }}>To</span>
          <input
            type="date"
            value={endDate}
            min={startDate}
            onChange={(e) => onChange(startDate, e.target.value)}
            style={DATE_INPUT_STYLE}
          />
        </label>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// SEOCentre main component
// ---------------------------------------------------------------------------

export default function SEOCentre() {
  const defaults = defaultDateRange()
  const [startDate, setStartDate] = useState(defaults.startDate)
  const [endDate, setEndDate] = useState(defaults.endDate)

  const [gscData, setGscData] = useState<GscData | null>(null)
  const [healthData, setHealthData] = useState<HealthData | null>(null)
  const [contentPerfData, setContentPerfData] = useState<ContentPerformanceData | null>(null)

  const [loadingGsc, setLoadingGsc] = useState(true)
  const [loadingHealth, setLoadingHealth] = useState(true)
  const [loadingContentPerf, setLoadingContentPerf] = useState(false)

  const [activeTab, setActiveTab] = useState<'metrics' | 'gaps' | 'health' | 'content-performance'>('metrics')

  // ---------------------------------------------------------------------------
  // Fetch GSC data
  // ---------------------------------------------------------------------------

  const fetchGsc = useCallback(async (start: string, end: string) => {
    setLoadingGsc(true)
    try {
      const res = await fetch(
        `/api/analytics?type=seo&startDate=${start}&endDate=${end}`
      )
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string }
        toast.error(data.error ?? 'Failed to load GSC data')
        return
      }
      const data = (await res.json()) as GscData
      setGscData(data)
      if (data.error) {
        toast(`GSC warning: ${data.error}`, { icon: '⚠️' })
      }
    } catch {
      toast.error('Network error loading GSC data')
    } finally {
      setLoadingGsc(false)
    }
  }, [])

  // ---------------------------------------------------------------------------
  // Fetch article health data
  // ---------------------------------------------------------------------------

  const fetchHealth = useCallback(async () => {
    setLoadingHealth(true)
    try {
      const res = await fetch('/api/seo/health?threshold=0.8')
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string }
        toast.error(data.error ?? 'Failed to load article health scores')
        return
      }
      const data = (await res.json()) as HealthData
      setHealthData(data)
    } catch {
      toast.error('Network error loading health scores')
    } finally {
      setLoadingHealth(false)
    }
  }, [])

  // ---------------------------------------------------------------------------
  // Fetch content performance data
  // ---------------------------------------------------------------------------

  const fetchContentPerf = useCallback(async (start: string, end: string) => {
    setLoadingContentPerf(true)
    try {
      const res = await fetch(
        `/api/analytics/content-performance?startDate=${start}&endDate=${end}`
      )
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string }
        toast.error(data.error ?? 'Failed to load content performance data')
        return
      }
      const data = (await res.json()) as ContentPerformanceData
      setContentPerfData(data)
      if (data.error) {
        toast(`Content performance warning: ${data.error}`, { icon: '⚠️' })
      }
    } catch {
      toast.error('Network error loading content performance data')
    } finally {
      setLoadingContentPerf(false)
    }
  }, [])

  // ---------------------------------------------------------------------------
  // Initial load
  // ---------------------------------------------------------------------------

  useEffect(() => {
    fetchGsc(startDate, endDate)
    fetchHealth()
    fetchContentPerf(startDate, endDate)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ---------------------------------------------------------------------------
  // Date range change — refetch GSC only
  // ---------------------------------------------------------------------------

  function handleDateChange(start: string, end: string) {
    setStartDate(start)
    setEndDate(end)
    fetchGsc(start, end)
    fetchContentPerf(start, end)
  }

  // ---------------------------------------------------------------------------
  // "Create article" shortcut — opens Content Studio via URL
  // ---------------------------------------------------------------------------

  function handleCreateArticle(keyword: string) {
    // Navigate to content page with keyword pre-populated as a query param
    const url = `/admin/content?keyword=${encodeURIComponent(keyword)}`
    window.open(url, '_blank', 'noopener,noreferrer')
  }

  // ---------------------------------------------------------------------------
  // Refresh all
  // ---------------------------------------------------------------------------

  async function handleRefreshAll() {
    await Promise.all([fetchGsc(startDate, endDate), fetchHealth()])
  }

  const loading = loadingGsc || loadingHealth

  // ---------------------------------------------------------------------------
  // Tab definitions
  // ---------------------------------------------------------------------------

  // On the image you shared the tab labels wrap badly on mobile.
  // Using shorter labels (icon-only on xs) is handled via CSS — here we keep
  // the full labels and let the seo-tab-bar class handle horizontal scroll.
  const tabs = [
    {
      key: 'metrics' as const,
      label: 'GSC Metrics',
      count: gscData?.rows.length ?? 0,
      color: '#3b82f6',
      icon: <TrendingUp size={12} />,
    },
    {
      key: 'gaps' as const,
      label: 'Topic Gaps',
      count: gscData?.topicGaps.length ?? 0,
      color: '#f59e0b',
      icon: <Search size={12} />,
    },
    {
      key: 'health' as const,
      label: 'Article Health',
      count: healthData?.failingCount ?? 0,
      countLabel: healthData ? `${healthData.failingCount} failing` : '—',
      color: '#ef4444',
      icon: <AlertTriangle size={12} />,
    },
    {
      key: 'content-performance' as const,
      label: 'Content Performance',
      count: contentPerfData?.articles.length ?? 0,
      color: '#22c55e',
      icon: <FileText size={12} />,
    },
  ]

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>

      {/* ── Header ─────────────────────────────────────────────────── */}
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
            SEO Centre
          </h2>
          <p style={{ fontSize: 9, color: '#8994a2', margin: 0 }}>
            Organic search performance, topic gaps, and on-page health
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {loading && <span style={{ fontSize: 9, color: '#8994a2' }}>Loading…</span>}
          <button
            type="button"
            onClick={handleRefreshAll}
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
      </div>

      {/* ── Date range picker ──────────────────────────────────────── */}
      <div>
        <DateRangePicker
          startDate={startDate}
          endDate={endDate}
          onChange={handleDateChange}
        />
      </div>

      {/* ── Tab bar ────────────────────────────────────────────────── */}
      <div className="seo-tab-bar">
        {tabs.map((tab) => {
          const isActive = activeTab === tab.key
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                padding: '8px 14px',
                borderRadius: '4px 4px 0 0',
                border: 'none',
                borderBottom: isActive ? `2px solid ${tab.color}` : '2px solid transparent',
                background: isActive ? '#fff' : 'transparent',
                color: isActive ? tab.color : '#8994a2',
                fontSize: 10,
                fontWeight: isActive ? 700 : 500,
                cursor: 'pointer',
                transition: 'color 0.1s, border-color 0.1s',
                marginBottom: -1,
              }}
            >
              <span style={{ display: 'flex' }}>{tab.icon}</span>
              {tab.label}
              <span
                style={{
                  fontSize: 9,
                  fontWeight: 700,
                  color: isActive ? tab.color : '#8994a2',
                  background: isActive ? `${tab.color}18` : '#f1f5f9',
                  borderRadius: 10,
                  padding: '1px 6px',
                }}
              >
                {tab.key === 'health' && healthData
                  ? tab.countLabel
                  : tab.count.toLocaleString()}
              </span>
            </button>
          )
        })}
      </div>

      {/* ── Tab content ────────────────────────────────────────────── */}
      <div
        style={{
          border: '1px solid #e2e8f0',
          borderRadius: 6,
          overflow: 'hidden',
          background: '#fff',
        }}
      >

        {/* GSC Metrics panel */}
        {activeTab === 'metrics' && (
          <>
            <SectionHeader
              icon={<TrendingUp size={14} />}
              title="Google Search Console — Keyword Performance"
              subtitle={
                gscData
                  ? `${gscData.dateRange.startDate} → ${gscData.dateRange.endDate} · ${gscData.rows.length} keywords`
                  : undefined
              }
              accentColor="#3b82f6"
            />
            {loadingGsc ? <SkeletonTable rows={8} cols={5} /> : <GscMetricsTable rows={gscData?.rows ?? []} />}
          </>
        )}

        {/* Topic Gaps panel */}
        {activeTab === 'gaps' && (
          <>
            <SectionHeader
              icon={<Search size={14} />}
              title="Topic Gaps"
              subtitle="Keywords with >100 impressions but no matching Published Article"
              accentColor="#f59e0b"
            />
            {loadingGsc
              ? <SkeletonTable rows={5} cols={4} />
              : <TopicGapsPanel gaps={gscData?.topicGaps ?? []} onCreateArticle={handleCreateArticle} />}
          </>
        )}

        {/* Article Health panel */}
        {activeTab === 'health' && (
          <>
            <SectionHeader
              icon={<AlertTriangle size={14} />}
              title="Article SEO Health"
              subtitle={
                healthData
                  ? `${healthData.total} published articles · ${healthData.failingCount} below 80% threshold`
                  : undefined
              }
              accentColor="#ef4444"
            />
            {loadingHealth
              ? <SkeletonTable rows={4} cols={1} />
              : <ArticleHealthTable
                  failingArticles={healthData?.failingArticles ?? []}
                  passingArticles={healthData?.passingArticles ?? []}
                  threshold={healthData?.threshold ?? 0.8}
                />}
          </>
        )}

        {/* Content Performance panel */}
        {activeTab === 'content-performance' && (
          <>
            <SectionHeader
              icon={<FileText size={14} />}
              title="Content Performance"
              subtitle={
                contentPerfData && !contentPerfData.error
                  ? `${contentPerfData.articles.length} articles · organic impressions & clicks from GSC`
                  : undefined
              }
              accentColor="#22c55e"
            />
            {loadingContentPerf
              ? <SkeletonTable rows={6} cols={6} />
              : <ContentPerformanceTable data={contentPerfData} loading={false} />}
          </>
        )}
      </div>

      {/* ── Summary stats strip ────────────────────────────────────── */}
      {loading ? (
        <SkeletonStatStrip />
      ) : gscData && healthData ? (
        <div className="seo-stat-strip">
          {[
            { label: 'Total Impressions', value: gscData.rows.reduce((s, r) => s + r.impressions, 0).toLocaleString(), color: '#3b82f6' },
            { label: 'Total Clicks',      value: gscData.rows.reduce((s, r) => s + r.clicks, 0).toLocaleString(), color: '#22c55e' },
            {
              label: 'Avg Position',
              value: gscData.rows.length > 0
                ? formatPosition(gscData.rows.reduce((s, r) => s + r.position, 0) / gscData.rows.length)
                : '—',
              color: '#6366f1',
            },
            { label: 'Topic Gaps',      value: gscData.topicGaps.length.toLocaleString(), color: '#f59e0b' },
            { label: 'Articles Checked', value: healthData.total.toLocaleString(), color: '#1a2332' },
            {
              label: 'Failing Health',
              value: healthData.failingCount.toLocaleString(),
              color: healthData.failingCount > 0 ? '#ef4444' : '#22c55e',
            },
          ].map((stat) => (
            <div key={stat.label} className="seo-stat-card" style={{ borderTop: `3px solid ${stat.color}` }}>
              <div style={{ fontSize: 9, color: '#8994a2', marginBottom: 4 }}>{stat.label}</div>
              <div style={{ fontSize: 16, fontWeight: 700, color: stat.color }}>{stat.value}</div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}
