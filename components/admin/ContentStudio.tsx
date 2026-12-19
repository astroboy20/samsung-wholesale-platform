'use client'

/**
 * ContentStudio
 *
 * Pipeline view for the autonomous content engine. Displays Sanity
 * contentIdea and blogPost documents grouped into five status columns:
 *
 *   Needs Attention  — articles with editorialStatus 'inReview' (quality check failed)
 *   Scheduled        — articles with editorialStatus 'approved' and a future scheduledPublishAt
 *   Published        — articles with editorialStatus 'published'
 *   Ideas            — contentIdea documents with status 'new' or 'briefReady'
 *   Rejected         — articles with editorialStatus 'rejected'
 *
 * Header actions:
 *   "Run discovery now" → POST /api/content-jobs/weekly
 *   "Promote to article" (on briefReady ideas) → POST /api/content-jobs/generate
 *   "Reject" (on approved articles) → PATCH /api/content/articles/[id]
 *   "Open in Studio" → Sanity Studio document URL
 *
 * Requirements: 9.10
 */

import { useCallback, useEffect, useState } from 'react'
import {
  RefreshCw,
  ExternalLink,
  X,
  Zap,
  Clock,
  CheckCircle,
  Lightbulb,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  TrendingUp,
} from 'lucide-react'
import { toast } from 'sonner'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type IdeaStatus = 'new' | 'selected' | 'briefReady' | 'draftCreated' | 'rejected'
type ArticleStatus = 'draft' | 'inReview' | 'approved' | 'published' | 'rejected'

interface ContentIdea {
  _id: string
  title: string
  summary: string | null
  primaryKeyword: string | null
  priorityScore: number | null
  status: IdeaStatus
}

interface QualityCheck {
  name: string
  passed: boolean
  details: string | null
}

interface BlogPost {
  _id: string
  title: string
  slug: string | null
  primaryKeyword: string | null
  editorialStatus: ArticleStatus
  publishedAt: string | null
  scheduledPublishAt: string | null
  _createdAt: string
  qualityChecks: QualityCheck[] | null
}

// ---------------------------------------------------------------------------
// Article performance type (for ContentStudio compact table)
// ---------------------------------------------------------------------------

interface ArticlePerformanceData {
  articles: Array<{
    _id: string
    title: string
    slug: string
    primaryKeyword: string | null
    publishedAt: string | null
    total_impressions: number
    total_clicks: number
    avg_position: number | null
  }>
  dateRange: { startDate: string; endDate: string }
  error?: string
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatDateTime(iso: string | null): string {
  if (!iso) return '—'
  try {
    return new Date(iso).toLocaleString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return iso
  }
}

/**
 * Computes the next Monday at 05:00 WAT (04:00 UTC).
 */
function getNextMondayWAT(): Date {
  const now = new Date()
  const daysUntilMonday = (1 - now.getDay() + 7) % 7 || 7
  const next = new Date(now)
  next.setDate(now.getDate() + daysUntilMonday)
  next.setUTCHours(4, 0, 0, 0)
  return next
}

function getSanityStudioUrl(docId: string, type: 'blogPost' | 'contentIdea'): string {
  const studioUrl = process.env.NEXT_PUBLIC_SANITY_STUDIO_URL ?? '/studio'
  // Remove leading slash for path construction
  const base = studioUrl.replace(/\/$/, '')
  return `${base}/desk/${type};${docId}`
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function StatusPill({
  label,
  color,
}: {
  label: string
  color: string
}) {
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
      {label}
    </em>
  )
}

function ScorePill({
  score,
  max,
  failing,
}: {
  score: number
  max: number
  failing?: boolean
}) {
  const color = failing ? '#ef4444' : score >= max * 0.75 ? '#22c55e' : '#f59e0b'
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 2,
        fontSize: 9,
        fontWeight: 700,
        color,
        background: `${color}14`,
        borderRadius: 4,
        padding: '2px 6px',
      }}
    >
      {score}/{max}
    </span>
  )
}

// ---------------------------------------------------------------------------
// Article card
// ---------------------------------------------------------------------------

interface ArticleCardProps {
  post: BlogPost
  onReject?: (id: string) => void
  onPromoteArticle?: (id: string) => void
  rejecting?: boolean
}

function ArticleCard({ post, onReject, rejecting }: ArticleCardProps) {
  const [expanded, setExpanded] = useState(false)

  const failingChecks = (post.qualityChecks ?? []).filter((c) => !c.passed)
  const passCount = (post.qualityChecks ?? []).filter((c) => c.passed).length
  const totalChecks = post.qualityChecks?.length ?? 0
  const hasQualityData = totalChecks > 0

  return (
    <div
      style={{
        background: '#fff',
        border: '1px solid #e2e8f0',
        borderRadius: 6,
        padding: '12px 14px',
        marginBottom: 8,
      }}
    >
      {/* Title row */}
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, marginBottom: 6 }}>
        <span
          style={{
            flex: 1,
            fontSize: 11,
            fontWeight: 600,
            color: '#1a2332',
            lineHeight: 1.4,
          }}
        >
          {post.title}
        </span>
        <a
          href={getSanityStudioUrl(post._id, 'blogPost')}
          target="_blank"
          rel="noopener noreferrer"
          title="Open in Sanity Studio"
          style={{ color: '#8994a2', flexShrink: 0, marginTop: 1 }}
        >
          <ExternalLink size={12} />
        </a>
      </div>

      {/* Meta row */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 6,
          marginBottom: 8,
        }}
      >
        {post.primaryKeyword && (
          <span style={{ fontSize: 9, color: '#8994a2' }}>
            🔑 {post.primaryKeyword}
          </span>
        )}
        {post.scheduledPublishAt && (
          <span style={{ fontSize: 9, color: '#6366f1' }}>
            🗓 {formatDateTime(post.scheduledPublishAt)}
          </span>
        )}
        {post.publishedAt && (
          <span style={{ fontSize: 9, color: '#8994a2' }}>
            Published {formatDateTime(post.publishedAt)}
          </span>
        )}
        {hasQualityData && (
          <ScorePill
            score={passCount}
            max={totalChecks}
            failing={failingChecks.length > 0}
          />
        )}
      </div>

      {/* Quality check details — expandable for inReview articles */}
      {post.editorialStatus === 'inReview' && hasQualityData && (
        <>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              padding: '2px 0',
              marginBottom: expanded ? 8 : 0,
              fontSize: 9,
              fontWeight: 600,
              color: '#ef4444',
            }}
          >
            {expanded ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
            {failingChecks.length} failing check{failingChecks.length !== 1 ? 's' : ''}
          </button>

          {expanded && (
            <div
              style={{
                borderTop: '1px solid #f1f5f9',
                paddingTop: 8,
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
                marginBottom: 8,
              }}
            >
              {(post.qualityChecks ?? []).map((check, i) => (
                <div
                  key={i}
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 6,
                    fontSize: 9,
                    color: check.passed ? '#22c55e' : '#ef4444',
                  }}
                >
                  <span style={{ flexShrink: 0, marginTop: 1 }}>
                    {check.passed ? '✓' : '✗'}
                  </span>
                  <span>
                    <strong>{check.name}</strong>
                    {check.details && (
                      <span style={{ color: '#8994a2', fontWeight: 400 }}>
                        {' '}
                        — {check.details}
                      </span>
                    )}
                  </span>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* Actions */}
      {onReject && (
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            type="button"
            onClick={() => onReject(post._id)}
            disabled={rejecting}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              padding: '4px 10px',
              borderRadius: 4,
              border: '1px solid #fca5a5',
              background: rejecting ? '#f9fafb' : '#fff5f5',
              color: '#ef4444',
              fontSize: 9,
              fontWeight: 600,
              cursor: rejecting ? 'not-allowed' : 'pointer',
              opacity: rejecting ? 0.6 : 1,
            }}
          >
            <X size={10} />
            {rejecting ? 'Rejecting…' : 'Reject'}
          </button>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Idea card
// ---------------------------------------------------------------------------

interface IdeaCardProps {
  idea: ContentIdea
  onPromote?: (id: string) => void
  promoting?: boolean
}

function IdeaCard({ idea, onPromote, promoting }: IdeaCardProps) {
  return (
    <div
      style={{
        background: '#fff',
        border: '1px solid #e2e8f0',
        borderRadius: 6,
        padding: '12px 14px',
        marginBottom: 8,
      }}
    >
      {/* Title row */}
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, marginBottom: 6 }}>
        <span
          style={{
            flex: 1,
            fontSize: 11,
            fontWeight: 600,
            color: '#1a2332',
            lineHeight: 1.4,
          }}
        >
          {idea.title}
        </span>
        <a
          href={getSanityStudioUrl(idea._id, 'contentIdea')}
          target="_blank"
          rel="noopener noreferrer"
          title="Open in Sanity Studio"
          style={{ color: '#8994a2', flexShrink: 0, marginTop: 1 }}
        >
          <ExternalLink size={12} />
        </a>
      </div>

      {/* Meta row */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 6,
          marginBottom: idea.status === 'briefReady' ? 8 : 0,
        }}
      >
        {idea.primaryKeyword && (
          <span style={{ fontSize: 9, color: '#8994a2' }}>
            🔑 {idea.primaryKeyword}
          </span>
        )}
        {idea.priorityScore != null && (
          <ScorePill score={idea.priorityScore} max={25} />
        )}
        <StatusPill
          label={idea.status === 'briefReady' ? 'Brief ready' : 'New'}
          color={idea.status === 'briefReady' ? '#8b5cf6' : '#3b82f6'}
        />
      </div>

      {/* Promote action — only for briefReady ideas */}
      {idea.status === 'briefReady' && onPromote && (
        <div>
          <button
            type="button"
            onClick={() => onPromote(idea._id)}
            disabled={promoting}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              padding: '4px 10px',
              borderRadius: 4,
              border: 'none',
              background: promoting ? '#ede9fe' : '#8b5cf6',
              color: promoting ? '#7c3aed' : '#fff',
              fontSize: 9,
              fontWeight: 600,
              cursor: promoting ? 'not-allowed' : 'pointer',
              opacity: promoting ? 0.7 : 1,
            }}
          >
            <Zap size={10} />
            {promoting ? 'Generating…' : 'Promote to article'}
          </button>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Loading skeleton card
// ---------------------------------------------------------------------------

const SKELETON_BAR_STYLE: React.CSSProperties = {
  background: 'linear-gradient(90deg,#eef1f5 25%,#e2e6ec 50%,#eef1f5 75%)',
  backgroundSize: '200% 100%',
  animation: 'skeleton-shimmer 1.4s ease-in-out infinite',
}

function SkeletonCard() {
  return (
    <div
      aria-hidden
      style={{
        background: '#fff',
        border: '1px solid #e2e8f0',
        borderRadius: 6,
        padding: '12px 14px',
        marginBottom: 8,
      }}
    >
      <div style={{ ...SKELETON_BAR_STYLE, height: 10, width: '75%', borderRadius: 3, marginBottom: 8 }} />
      <div style={{ ...SKELETON_BAR_STYLE, height: 8, width: '45%', borderRadius: 3, marginBottom: 8 }} />
      <div style={{ ...SKELETON_BAR_STYLE, height: 8, width: '55%', borderRadius: 3 }} />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Pipeline column
// ---------------------------------------------------------------------------

interface ColumnProps {
  icon: React.ReactNode
  title: string
  color: string
  count: number
  loading?: boolean
  children: React.ReactNode
}

function PipelineColumn({ icon, title, color, count, loading, children }: ColumnProps) {
  return (
    <div
      style={{
        // Fluid basis so columns wrap onto new rows as the available
        // width shrinks (sidebar collapse, tablet, mobile) instead of
        // forcing horizontal scrolling.
        flex: '1 1 240px',
        minWidth: 240,
        maxWidth: 340,
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* Column header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          padding: '8px 12px',
          background: '#f8fafc',
          borderRadius: '6px 6px 0 0',
          borderBottom: `2px solid ${color}`,
          marginBottom: 12,
        }}
      >
        <span style={{ color, display: 'flex', alignItems: 'center' }}>{icon}</span>
        <span style={{ fontSize: 10, fontWeight: 700, color: '#1a2332' }}>{title}</span>
        <span
          style={{
            marginLeft: 'auto',
            fontSize: 9,
            fontWeight: 700,
            color,
            background: `${color}18`,
            borderRadius: 10,
            padding: '1px 7px',
          }}
        >
          {count}
        </span>
      </div>

      {/* Column content */}
      <div style={{ flex: 1, overflowY: 'auto' }}>
        {loading ? (
          <>
            <SkeletonCard />
            <SkeletonCard />
          </>
        ) : count === 0 ? (
          <div
            style={{
              padding: '20px 12px',
              textAlign: 'center',
              color: '#8994a2',
              fontSize: 9,
            }}
          >
            Nothing here yet
          </div>
        ) : (
          children
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// ContentStudio main component
// ---------------------------------------------------------------------------

export default function ContentStudio() {
  const [articles, setArticles] = useState<BlogPost[]>([])
  const [ideas, setIdeas] = useState<ContentIdea[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [runningDiscovery, setRunningDiscovery] = useState(false)
  const [rejectingId, setRejectingId] = useState<string | null>(null)
  const [promotingId, setPromotingId] = useState<string | null>(null)
  const [perfData, setPerfData] = useState<ArticlePerformanceData | null>(null)
  const [perfExpanded, setPerfExpanded] = useState(false)

  // ---------------------------------------------------------------------------
  // Data fetching
  // ---------------------------------------------------------------------------

  const fetchAll = useCallback(async () => {
    setLoading(true)
    setLoadError(false)
    try {
      const [articlesRes, ideasRes] = await Promise.all([
        fetch('/api/content/articles?limit=100'),
        fetch('/api/content/ideas'),
      ])

      if (!articlesRes.ok) throw new Error('Failed to fetch articles')
      if (!ideasRes.ok) throw new Error('Failed to fetch content ideas')

      const articlesData = await articlesRes.json() as { articles: BlogPost[] }
      const ideasData = await ideasRes.json() as { ideas: ContentIdea[] }

      setArticles(articlesData.articles ?? [])
      setIdeas(ideasData.ideas ?? [])
    } catch {
      setLoadError(true)
      toast.error('Could not load content pipeline. Please try again.')
    } finally {
      setLoading(false)
    }
  }, [])

  const fetchPerf = useCallback(async () => {
    // Last 28 days default range
    const end = new Date()
    end.setDate(end.getDate() - 1)
    const start = new Date()
    start.setDate(start.getDate() - 28)
    const startDate = start.toISOString().slice(0, 10)
    const endDate = end.toISOString().slice(0, 10)
    try {
      const res = await fetch(`/api/analytics/content-performance?startDate=${startDate}&endDate=${endDate}`)
      const data = await res.json() as ArticlePerformanceData
      if (res.status === 401) {
        // Session expired — redirect to login
        window.location.href = '/admin/login?returnTo=' + encodeURIComponent(window.location.pathname)
        return
      }
      // Surface the server-provided reason (e.g. GSC not configured) so the
      // panel shows an actionable message instead of a generic placeholder
      setPerfData(res.ok ? data : { articles: data?.articles ?? [], dateRange: data?.dateRange ?? { startDate, endDate }, error: data?.error ?? 'Failed to load performance data' })
    } catch {
      // Non-critical — show an explicit network-error state
      setPerfData({ articles: [], dateRange: { startDate, endDate }, error: 'Network error loading performance data' })
    }
  }, [])

  useEffect(() => {
    fetchAll()
    fetchPerf()
  }, [fetchAll, fetchPerf])

  // ---------------------------------------------------------------------------
  // Actions
  // ---------------------------------------------------------------------------

  async function handleRunDiscovery() {
    if (runningDiscovery) return
    setRunningDiscovery(true)
    try {
      const res = await fetch('/api/content-jobs/weekly', { method: 'POST' })
      if (!res.ok) {
        const data = await res.json().catch(() => ({})) as { error?: string }
        toast.error(data.error ?? 'Discovery job failed to start')
        return
      }
      toast.success('Content discovery started — results will appear shortly')
      // Refresh after a brief delay to allow the job to begin writing to Sanity
      setTimeout(() => { fetchAll() }, 3000)
    } catch {
      toast.error('Network error — please try again')
    } finally {
      setRunningDiscovery(false)
    }
  }

  async function handleRejectArticle(id: string) {
    setRejectingId(id)
    try {
      const res = await fetch(`/api/content/articles/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ editorialStatus: 'rejected' }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({})) as { error?: string }
        toast.error(data.error ?? 'Failed to reject article')
        return
      }
      toast.success('Article rejected')
      setArticles((prev) =>
        prev.map((a) => (a._id === id ? { ...a, editorialStatus: 'rejected' } : a))
      )
    } catch {
      toast.error('Network error — please try again')
    } finally {
      setRejectingId(null)
    }
  }

  async function handlePromoteIdea(ideaId: string) {
    setPromotingId(ideaId)
    try {
      const res = await fetch('/api/content-jobs/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ideaId }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({})) as { error?: string }
        toast.error(data.error ?? 'Article generation failed')
        return
      }
      const data = await res.json() as { qualityPassed?: boolean }
      if (data.qualityPassed) {
        toast.success('Article generated and scheduled')
      } else {
        toast('Article generated — quality checks failed, needs review', {
          icon: '⚠️',
        })
      }
      await fetchAll()
    } catch {
      toast.error('Network error — please try again')
    } finally {
      setPromotingId(null)
    }
  }

  // ---------------------------------------------------------------------------
  // Derived pipeline data
  // ---------------------------------------------------------------------------

  const needsAttention = articles.filter((a) => a.editorialStatus === 'inReview')

  const scheduled = articles.filter(
    (a) =>
      a.editorialStatus === 'approved' &&
      a.scheduledPublishAt &&
      new Date(a.scheduledPublishAt) > new Date()
  )

  const published = articles.filter((a) => a.editorialStatus === 'published')

  const pipelineIdeas = ideas.filter((i) => i.status === 'new' || i.status === 'briefReady')

  const rejected = articles.filter((a) => a.editorialStatus === 'rejected')

  // Next run time display
  const nextRunTime = formatDateTime(getNextMondayWAT().toISOString())

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 12,
          marginBottom: 20,
          padding: '12px 0',
          borderBottom: '1px solid #e2e8f0',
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
            Content Studio
          </h2>
          <p style={{ fontSize: 9, color: '#8994a2', margin: 0 }}>
            Next scheduled discovery run: {nextRunTime} WAT
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {loading && !loadError && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                fontSize: 9,
                color: '#8994a2',
              }}
            >
              <RefreshCw size={10} className="animate-spin" />
              Loading pipeline…
            </span>
          )}
          <button
            type="button"
            onClick={() => fetchAll()}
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
            <RefreshCw size={11} className={loading ? 'animate-spin' : undefined} />
            Refresh
          </button>
          <button
            type="button"
            onClick={handleRunDiscovery}
            disabled={runningDiscovery}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              padding: '6px 14px',
              borderRadius: 4,
              border: 'none',
              background: runningDiscovery ? '#d1fae5' : '#1a2332',
              color: runningDiscovery ? '#065f46' : '#fff',
              fontSize: 10,
              fontWeight: 600,
              cursor: runningDiscovery ? 'not-allowed' : 'pointer',
              opacity: runningDiscovery ? 0.8 : 1,
            }}
          >
            <Zap size={11} />
            {runningDiscovery ? 'Running…' : 'Run discovery now'}
          </button>
        </div>
      </div>

      {/* Load error — inline banner with retry */}
      {loadError && !loading && (
        <div
          role="alert"
          style={{
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 10,
            padding: '10px 14px',
            marginBottom: 16,
            border: '1px solid #fca5a5',
            background: '#fff5f5',
            borderRadius: 6,
            color: '#ef4444',
            fontSize: 10,
            fontWeight: 600,
          }}
        >
          <AlertCircle size={13} style={{ flexShrink: 0 }} />
          <span style={{ flex: 1 }}>
            Could not load the content pipeline. Check your connection and try again.
          </span>
          <button
            type="button"
            onClick={() => fetchAll()}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              padding: '4px 10px',
              borderRadius: 4,
              border: '1px solid #fca5a5',
              background: '#fff',
              color: '#ef4444',
              fontSize: 9,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <RefreshCw size={10} />
            Retry
          </button>
        </div>
      )}

      {/* Pipeline columns — wrap instead of scroll on narrow screens */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 16,
          paddingBottom: 16,
          alignItems: 'flex-start',
        }}
      >
        {/* Needs Attention */}
        <PipelineColumn
          icon={<AlertCircle size={13} />}
          title="Needs Attention"
          color="#ef4444"
          count={needsAttention.length}
          loading={loading}
        >
          {needsAttention.map((post) => (
            <ArticleCard
              key={post._id}
              post={post}
              onReject={handleRejectArticle}
              rejecting={rejectingId === post._id}
            />
          ))}
        </PipelineColumn>

        {/* Scheduled */}
        <PipelineColumn
          icon={<Clock size={13} />}
          title="Scheduled"
          color="#6366f1"
          count={scheduled.length}
          loading={loading}
        >
          {scheduled.map((post) => (
            <ArticleCard
              key={post._id}
              post={post}
              onReject={handleRejectArticle}
              rejecting={rejectingId === post._id}
            />
          ))}
        </PipelineColumn>

        {/* Published */}
        <PipelineColumn
          icon={<CheckCircle size={13} />}
          title="Published"
          color="#22c55e"
          count={published.length}
          loading={loading}
        >
          {published.map((post) => (
            <ArticleCard key={post._id} post={post} />
          ))}
        </PipelineColumn>

        {/* Ideas */}
        <PipelineColumn
          icon={<Lightbulb size={13} />}
          title="Ideas"
          color="#f59e0b"
          count={pipelineIdeas.length}
          loading={loading}
        >
          {pipelineIdeas.map((idea) => (
            <IdeaCard
              key={idea._id}
              idea={idea}
              onPromote={handlePromoteIdea}
              promoting={promotingId === idea._id}
            />
          ))}
        </PipelineColumn>

        {/* Rejected */}
        <PipelineColumn
          icon={<X size={13} />}
          title="Rejected"
          color="#8994a2"
          count={rejected.length}
          loading={loading}
        >
          {rejected.map((post) => (
            <ArticleCard key={post._id} post={post} />
          ))}
        </PipelineColumn>
      </div>

      {/* ── Content Performance section ─────────────────────────────── */}
      <div
        style={{
          border: '1px solid #e2e8f0',
          borderRadius: 6,
          overflow: 'hidden',
          background: '#fff',
        }}
      >
        {/* Collapsible header */}
        <button
          type="button"
          onClick={() => setPerfExpanded((v) => !v)}
          style={{
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '10px 14px',
            background: '#f8fafc',
            border: 'none',
            borderBottom: perfExpanded ? '2px solid #22c55e' : 'none',
            cursor: 'pointer',
            textAlign: 'left',
          }}
        >
          <span style={{ color: '#22c55e', display: 'flex' }}><TrendingUp size={14} /></span>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: '#1a2332' }}>Content Performance</div>
            <div style={{ fontSize: 9, color: '#8994a2', marginTop: 1 }}>
              {perfData && !perfData.error
                ? `${perfData.articles.length} articles · organic impressions and clicks from GSC · last 28 days`
                : 'GSC organic performance per article · last 28 days'}
            </div>
          </div>
          <span style={{ color: '#8994a2', display: 'flex' }}>
            {perfExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          </span>
        </button>

        {perfExpanded && (
          <div>
            {!perfData && (
              <div style={{ padding: '12px 16px 16px', display: 'flex', flexDirection: 'column', gap: 10 }}>
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} aria-hidden style={{ display: 'flex', gap: 12 }}>
                    <div style={{ ...SKELETON_BAR_STYLE, height: 9, width: '38%', borderRadius: 3 }} />
                    <div style={{ ...SKELETON_BAR_STYLE, height: 9, width: '12%', borderRadius: 3 }} />
                    <div style={{ ...SKELETON_BAR_STYLE, height: 9, width: '12%', borderRadius: 3 }} />
                    <div style={{ ...SKELETON_BAR_STYLE, height: 9, width: '14%', borderRadius: 3 }} />
                  </div>
                ))}
                <div style={{ textAlign: 'center', color: '#8994a2', fontSize: 10 }}>
                  Loading performance data…
                </div>
              </div>
            )}
            {perfData?.error && (
              <div style={{ padding: '20px 16px', textAlign: 'center', color: '#8994a2', fontSize: 10 }}>
                {perfData.error}
              </div>
            )}
            {perfData && !perfData.error && perfData.articles.length === 0 && (
              <div style={{ padding: '20px 16px', textAlign: 'center', color: '#8994a2', fontSize: 10 }}>
                No published articles with GSC data found.
              </div>
            )}
            {perfData && !perfData.error && perfData.articles.length > 0 && (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 10 }}>
                  <thead>
                    <tr>
                      <th style={{ padding: '7px 10px', fontSize: 9, fontWeight: 700, color: '#8994a2', textAlign: 'left', background: '#f8fafc', whiteSpace: 'nowrap' }}>
                        Article
                      </th>
                      <th style={{ padding: '7px 10px', fontSize: 9, fontWeight: 700, color: '#8994a2', textAlign: 'right', background: '#f8fafc', whiteSpace: 'nowrap' }}>
                        Impressions
                      </th>
                      <th style={{ padding: '7px 10px', fontSize: 9, fontWeight: 700, color: '#8994a2', textAlign: 'right', background: '#f8fafc', whiteSpace: 'nowrap' }}>
                        Clicks
                      </th>
                      <th style={{ padding: '7px 10px', fontSize: 9, fontWeight: 700, color: '#8994a2', textAlign: 'right', background: '#f8fafc', whiteSpace: 'nowrap' }}>
                        Avg Position
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {perfData.articles.map((article) => (
                      <tr key={article._id} style={{ background: '#fff' }}>
                        <td style={{ padding: '8px 10px', fontSize: 10, color: '#1a2332', borderBottom: '1px solid #f1f5f9', maxWidth: 320 }}>
                          <span
                            style={{
                              fontWeight: 600,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              display: 'block',
                              maxWidth: 300,
                            }}
                            title={article.title}
                          >
                            {article.title}
                          </span>
                          {article.primaryKeyword && (
                            <span style={{ fontSize: 9, color: '#8994a2' }}>🔑 {article.primaryKeyword}</span>
                          )}
                        </td>
                        <td style={{ padding: '8px 10px', fontSize: 10, color: '#1a2332', borderBottom: '1px solid #f1f5f9', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                          {article.total_impressions > 0 ? article.total_impressions.toLocaleString() : <span style={{ color: '#c4cdd6' }}>—</span>}
                        </td>
                        <td style={{ padding: '8px 10px', fontSize: 10, color: '#1a2332', borderBottom: '1px solid #f1f5f9', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                          {article.total_clicks > 0 ? article.total_clicks.toLocaleString() : <span style={{ color: '#c4cdd6' }}>—</span>}
                        </td>
                        <td style={{ padding: '8px 10px', fontSize: 10, color: '#1a2332', borderBottom: '1px solid #f1f5f9', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                          {article.avg_position != null ? article.avg_position.toFixed(1) : <span style={{ color: '#c4cdd6' }}>—</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
