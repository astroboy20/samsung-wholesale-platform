'use client'

/**
 * AutomationRegistry
 *
 * Displays all configured workflows with:
 *   - Status badge (Running / Completed / Queued / Failed / Paused)
 *   - Last run timestamp and duration
 *   - Manual trigger button (Editor+)
 *   - Emergency Stop with confirmation modal (Super Admin only)
 *   - System health score (% successful runs last 30 days)
 *
 * Requirements: 13.1, 13.2, 13.3, 13.4, 13.7
 */

import { useCallback, useEffect, useState } from 'react'
import {
  RefreshCw,
  Play,
  AlertTriangle,
  CheckCircle,
  Clock,
  Loader,
  XCircle,
  X,
  Activity,
  Zap,
} from 'lucide-react'
import { toast } from 'sonner'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type WorkflowStatus = 'Active' | 'Paused' | 'Disabled'
type RunStatus = 'Running' | 'Completed' | 'Failed' | 'Queued'
type TriggerType = 'scheduled' | 'event'

interface Workflow {
  id: string
  name: string
  trigger_type: TriggerType
  category: string
  cron_expression: string | null
  status: WorkflowStatus
  is_paused: boolean
  last_run_at: string | null
  last_run_duration_ms: number | null
  last_run_status: RunStatus | null
  last_run_error: string | null
  last_run_trigger_source: 'scheduled' | 'manual' | 'event' | null
}

interface WorkflowsResponse {
  workflows: Workflow[]
  health_score_pct?: number
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const RUN_STATUS_COLOR: Record<RunStatus, string> = {
  Running: '#3b82f6',
  Completed: '#22c55e',
  Failed: '#ef4444',
  Queued: '#f59e0b',
}

const WORKFLOW_STATUS_COLOR: Record<WorkflowStatus, string> = {
  Active: '#22c55e',
  Paused: '#f59e0b',
  Disabled: '#8994a2',
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatRelativeTime(iso: string | null): string {
  if (!iso) return 'Never'
  try {
    const diff = Date.now() - new Date(iso).getTime()
    const mins = Math.floor(diff / 60_000)
    const hours = Math.floor(diff / 3_600_000)
    const days = Math.floor(diff / 86_400_000)
    if (mins < 1) return 'Just now'
    if (mins < 60) return `${mins}m ago`
    if (hours < 24) return `${hours}h ago`
    return `${days}d ago`
  } catch {
    return iso
  }
}

function formatDuration(ms: number | null): string {
  if (ms == null) return '—'
  if (ms < 1000) return `${ms}ms`
  return `${(ms / 1000).toFixed(1)}s`
}

function formatTriggerType(trigger: TriggerType, cron: string | null): string {
  if (trigger === 'scheduled' && cron) return `Scheduled (${cron})`
  if (trigger === 'scheduled') return 'Scheduled'
  return 'Event-driven'
}

function computeHealthScore(workflows: Workflow[]): number {
  const withRuns = workflows.filter((w) => w.last_run_status !== null)
  if (withRuns.length === 0) return 100
  const successful = withRuns.filter((w) => w.last_run_status === 'Completed').length
  return Math.round((successful / withRuns.length) * 100)
}

// ---------------------------------------------------------------------------
// Skeleton loader
// ---------------------------------------------------------------------------

const SHIMMER: React.CSSProperties = {
  background: 'linear-gradient(90deg,#eef1f5 25%,#e2e6ec 50%,#eef1f5 75%)',
  backgroundSize: '200% 100%',
  animation: 'skeleton-shimmer 1.4s ease-in-out infinite',
  borderRadius: 4,
}

function SkeletonRow() {
  return (
    <div
      aria-hidden
      style={{
        display: 'grid',
        gridTemplateColumns: '1.8fr 0.8fr 0.9fr 0.9fr 0.8fr 0.6fr 0.7fr',
        gap: 12,
        padding: '12px 20px',
        borderBottom: '1px solid #f1f5f9',
        alignItems: 'center',
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
        <div style={{ ...SHIMMER, height: 10, width: '70%' }} />
        <div style={{ ...SHIMMER, height: 8, width: '45%' }} />
      </div>
      <div style={{ ...SHIMMER, height: 18, width: 60, borderRadius: 4 }} />
      <div style={{ ...SHIMMER, height: 18, width: 70, borderRadius: 4 }} />
      <div style={{ ...SHIMMER, height: 9, width: 55 }} />
      <div style={{ ...SHIMMER, height: 9, width: 40 }} />
      <div style={{ ...SHIMMER, height: 9, width: 60 }} />
      <div style={{ ...SHIMMER, height: 26, width: 72, borderRadius: 4 }} />
    </div>
  )
}

function SkeletonHeaderStats() {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 20, flexWrap: 'wrap' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div style={{ ...SHIMMER, height: 14, width: 160 }} />
        <div style={{ ...SHIMMER, height: 9, width: 110 }} />
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <div style={{ ...SHIMMER, width: 52, height: 52, borderRadius: '50%' }} />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
          <div style={{ ...SHIMMER, height: 10, width: 90 }} />
          <div style={{ ...SHIMMER, height: 8, width: 70 }} />
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function RunStatusBadge({ status }: { status: RunStatus | null }) {
  if (!status) return <span style={{ fontSize: 9, color: '#8994a2' }}>No runs yet</span>
  const color = RUN_STATUS_COLOR[status] ?? '#8994a2'
  const Icon =
    status === 'Running'
      ? Loader
      : status === 'Completed'
        ? CheckCircle
        : status === 'Failed'
          ? XCircle
          : Clock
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
      <Icon
        size={9}
        style={{
          flexShrink: 0,
          animation: status === 'Running' ? 'spin 1s linear infinite' : undefined,
        }}
      />
      {status}
    </em>
  )
}

function WorkflowStatusBadge({ status }: { status: WorkflowStatus }) {
  const color = WORKFLOW_STATUS_COLOR[status] ?? '#8994a2'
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

function HealthScoreRing({ score }: { score: number }) {
  const color = score >= 90 ? '#22c55e' : score >= 70 ? '#f59e0b' : '#ef4444'
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
      <div
        style={{
          width: 52,
          height: 52,
          borderRadius: '50%',
          border: `4px solid ${color}`,
          background: `${color}14`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <span style={{ fontSize: 13, fontWeight: 800, color, lineHeight: 1 }}>{score}%</span>
      </div>
      <span style={{ fontSize: 8, color: '#8994a2', textAlign: 'center' }}>Success rate</span>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Emergency Stop Modal
// ---------------------------------------------------------------------------

interface EmergencyStopModalProps {
  onConfirm: () => void
  onCancel: () => void
  confirming: boolean
}

function EmergencyStopModal({ onConfirm, onCancel, confirming }: EmergencyStopModalProps) {
  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.5)',
        zIndex: 1000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
      onClick={onCancel}
    >
      <div
        style={{
          background: '#fff',
          borderRadius: 8,
          padding: 24,
          width: '100%',
          maxWidth: 420,
          boxShadow: '0 8px 32px rgba(0,0,0,0.2)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 16,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <AlertTriangle size={18} color="#ef4444" />
            <span style={{ fontWeight: 700, fontSize: 13, color: '#1a2332' }}>Emergency Stop</span>
          </div>
          <button
            type="button"
            onClick={onCancel}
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

        <p style={{ fontSize: 11, color: '#374151', lineHeight: 1.6, marginBottom: 20 }}>
          This will <strong>pause all workflows immediately</strong>. Any in-flight database
          operations will complete before the next scheduled trigger fires.
          <br /><br />
          Are you sure you want to halt all automation?
        </p>

        <div
          style={{
            background: '#fef2f2',
            border: '1px solid #fca5a5',
            borderRadius: 6,
            padding: '10px 12px',
            marginBottom: 20,
          }}
        >
          <span style={{ fontSize: 10, color: '#b91c1c', fontWeight: 600 }}>
            ⚠ This action requires Super Admin permissions and cannot be undone automatically.
            You will need to manually resume each workflow.
          </span>
        </div>

        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button
            type="button"
            onClick={onCancel}
            disabled={confirming}
            style={{
              padding: '7px 16px',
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
            onClick={onConfirm}
            disabled={confirming}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              padding: '7px 16px',
              borderRadius: 4,
              border: 'none',
              background: confirming ? '#fca5a5' : '#ef4444',
              color: '#fff',
              fontSize: 10,
              cursor: confirming ? 'not-allowed' : 'pointer',
              fontWeight: 700,
              opacity: confirming ? 0.7 : 1,
            }}
          >
            <AlertTriangle size={11} />
            {confirming ? 'Stopping…' : 'Yes, stop all workflows'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// WorkflowCard — mobile-friendly card view
// ---------------------------------------------------------------------------

interface WorkflowCardProps {
  workflow: Workflow
  onTrigger: (id: string, name: string) => void
  triggering: boolean
}

function WorkflowCard({ workflow, onTrigger, triggering }: WorkflowCardProps) {
  const canTrigger = workflow.status !== 'Disabled' && !workflow.is_paused
  const needsAttention = workflow.last_run_status === 'Failed'

  return (
    <div
      style={{
        background: needsAttention ? '#fff5f5' : '#fff',
        border: '1px solid #e2e8f0',
        borderLeft: needsAttention ? '3px solid #ef4444' : '3px solid transparent',
        borderRadius: 6,
        padding: '12px 14px',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      }}
    >
      {/* Top row: name + workflow status */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
        <div>
          <div style={{ fontSize: 11, fontWeight: 700, color: '#1a2332' }}>{workflow.name}</div>
          <div style={{ fontSize: 9, color: '#8994a2', marginTop: 2 }}>{workflow.category}</div>
        </div>
        <WorkflowStatusBadge status={workflow.status} />
      </div>

      {/* Stats row */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
        <RunStatusBadge status={workflow.last_run_status} />
        <span style={{ fontSize: 9, color: '#8994a2' }}>{formatRelativeTime(workflow.last_run_at)}</span>
        <span style={{ fontSize: 9, color: '#8994a2' }}>{formatDuration(workflow.last_run_duration_ms)}</span>
        <span style={{ fontSize: 9, color: '#8994a2' }} title={formatTriggerType(workflow.trigger_type, workflow.cron_expression)}>
          {workflow.trigger_type === 'scheduled' ? '🕐 Scheduled' : '⚡ Event'}
        </span>
      </div>

      {/* Action */}
      {canTrigger ? (
        <button
          type="button"
          onClick={() => onTrigger(workflow.id, workflow.name)}
          disabled={triggering}
          style={{
            alignSelf: 'flex-start',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
            padding: '5px 12px',
            borderRadius: 4,
            border: 'none',
            background: triggering ? '#dbeafe' : '#1a2332',
            color: triggering ? '#1d4ed8' : '#fff',
            fontSize: 9,
            fontWeight: 600,
            cursor: triggering ? 'not-allowed' : 'pointer',
            opacity: triggering ? 0.7 : 1,
          }}
        >
          {triggering ? <Loader size={9} /> : <Play size={9} />}
          {triggering ? 'Running…' : 'Run now'}
        </button>
      ) : (
        <span style={{ fontSize: 9, color: '#8994a2', fontStyle: 'italic' }}>
          {workflow.is_paused ? 'Paused' : 'Disabled'}
        </span>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// WorkflowRow — desktop table row
// ---------------------------------------------------------------------------

interface WorkflowRowProps {
  workflow: Workflow
  onTrigger: (id: string, name: string) => void
  triggering: boolean
}

function WorkflowRow({ workflow, onTrigger, triggering }: WorkflowRowProps) {
  const canTrigger = workflow.status !== 'Disabled' && !workflow.is_paused
  const needsAttention = workflow.last_run_status === 'Failed'

  return (
    <div
      className="data-row"
      style={{
        gridTemplateColumns: '1.8fr 0.8fr 0.9fr 0.9fr 0.8fr 0.6fr 0.7fr',
        background: needsAttention ? '#fff5f5' : undefined,
        borderLeft: needsAttention ? '3px solid #ef4444' : '3px solid transparent',
      }}
    >
      <span className="device-name">
        <b style={{ fontSize: 10 }}>{workflow.name}</b>
        <small>{workflow.category}</small>
      </span>
      <span><WorkflowStatusBadge status={workflow.status} /></span>
      <span><RunStatusBadge status={workflow.last_run_status} /></span>
      <span style={{ fontSize: 9, color: '#8994a2' }}>{formatRelativeTime(workflow.last_run_at)}</span>
      <span style={{ fontSize: 9, color: '#8994a2' }}>{formatDuration(workflow.last_run_duration_ms)}</span>
      <span
        style={{ fontSize: 8, color: '#8994a2', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
        title={formatTriggerType(workflow.trigger_type, workflow.cron_expression)}
      >
        {workflow.trigger_type === 'scheduled' ? '🕐 Scheduled' : '⚡ Event'}
      </span>
      <span>
        {canTrigger ? (
          <button
            type="button"
            onClick={() => onTrigger(workflow.id, workflow.name)}
            disabled={triggering}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              padding: '3px 10px',
              borderRadius: 4,
              border: 'none',
              background: triggering ? '#dbeafe' : '#1a2332',
              color: triggering ? '#1d4ed8' : '#fff',
              fontSize: 9,
              fontWeight: 600,
              cursor: triggering ? 'not-allowed' : 'pointer',
              opacity: triggering ? 0.7 : 1,
              whiteSpace: 'nowrap',
            }}
          >
            {triggering ? <Loader size={9} /> : <Play size={9} />}
            {triggering ? 'Running…' : 'Run now'}
          </button>
        ) : (
          <span style={{ fontSize: 9, color: '#8994a2', fontStyle: 'italic' }}>
            {workflow.is_paused ? 'Paused' : 'Disabled'}
          </span>
        )}
      </span>
    </div>
  )
}

// ---------------------------------------------------------------------------
// AutomationRegistry
// ---------------------------------------------------------------------------

export default function AutomationRegistry() {
  const [workflows, setWorkflows] = useState<Workflow[]>([])
  const [loading, setLoading] = useState(true)
  const [triggeringId, setTriggeringId] = useState<string | null>(null)
  const [runningAll, setRunningAll] = useState(false)
  const [showStopModal, setShowStopModal] = useState(false)
  const [confirmingStop, setConfirmingStop] = useState(false)
  const [categoryFilter, setCategoryFilter] = useState<string>('All')

  // ---------------------------------------------------------------------------
  // Fetch
  // ---------------------------------------------------------------------------

  const fetchWorkflows = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/automation/workflows')
      if (!res.ok) throw new Error('Failed to fetch workflows')
      const data = (await res.json()) as WorkflowsResponse
      setWorkflows(data.workflows ?? [])
    } catch {
      toast.error('Could not load workflows. Please try again.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchWorkflows()
  }, [fetchWorkflows])

  // ---------------------------------------------------------------------------
  // Trigger
  // ---------------------------------------------------------------------------

  async function handleTrigger(id: string, name: string) {
    if (triggeringId) return
    setTriggeringId(id)
    try {
      const res = await fetch(`/api/automation/workflows/${id}/trigger`, { method: 'POST' })
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string }
        toast.error(data.error ?? `Failed to trigger ${name}`)
        return
      }
      toast.success(`${name} triggered — check status in a moment`)
      setTimeout(() => fetchWorkflows(), 1500)
    } catch {
      toast.error('Network error — please try again')
    } finally {
      setTriggeringId(null)
    }
  }

  // ---------------------------------------------------------------------------
  // Run All
  // ---------------------------------------------------------------------------

  async function handleRunAll() {
    if (runningAll) return
    const CONTENT_STUDIO_ONLY = new Set(['content-discovery', 'topic-discovery'])
    const triggerable = filtered.filter(
      (w) => w.status !== 'Disabled' && !w.is_paused && !CONTENT_STUDIO_ONLY.has(w.name),
    )
    if (triggerable.length === 0) {
      toast('No triggerable workflows in this view.')
      return
    }
    setRunningAll(true)
    let succeeded = 0
    let failed = 0
    for (const wf of triggerable) {
      try {
        const res = await fetch(`/api/automation/workflows/${wf.id}/trigger`, { method: 'POST' })
        if (res.ok) { succeeded++ } else { failed++ }
      } catch { failed++ }
    }
    toast(
      failed === 0
        ? `All ${succeeded} workflow${succeeded !== 1 ? 's' : ''} triggered successfully`
        : `${succeeded} triggered, ${failed} failed — check individual rows`,
    )
    setRunningAll(false)
    setTimeout(() => fetchWorkflows(), 1500)
  }

  // ---------------------------------------------------------------------------
  // Emergency Stop
  // ---------------------------------------------------------------------------

  async function handleEmergencyStop() {
    setConfirmingStop(true)
    try {
      const res = await fetch('/api/automation/emergency-stop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: true }),
      })
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string }
        toast.error(data.error ?? 'Emergency Stop failed')
        return
      }
      const data = (await res.json()) as { paused_count?: number }
      toast(`Emergency Stop activated — ${data.paused_count ?? 0} workflow(s) paused`, {
        icon: '🛑',
        duration: 5000,
      })
      setShowStopModal(false)
      await fetchWorkflows()
    } catch {
      toast.error('Network error — could not activate Emergency Stop')
    } finally {
      setConfirmingStop(false)
    }
  }

  // ---------------------------------------------------------------------------
  // Derived data
  // ---------------------------------------------------------------------------

  const categories = ['All', ...Array.from(new Set(workflows.map((w) => w.category))).sort()]
  const filtered =
    categoryFilter === 'All' ? workflows : workflows.filter((w) => w.category === categoryFilter)

  const failedCount = workflows.filter((w) => w.last_run_status === 'Failed').length
  const pausedCount = workflows.filter((w) => w.is_paused).length
  const healthScore = computeHealthScore(workflows)

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  return (
    <>
      {showStopModal && (
        <EmergencyStopModal
          onConfirm={handleEmergencyStop}
          onCancel={() => setShowStopModal(false)}
          confirming={confirmingStop}
        />
      )}

      <div className="inventory-panel">
        {/* ── Header ───────────────────────────────────────────────── */}
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 12,
            padding: '16px 20px',
            borderBottom: '1px solid #e2e8f0',
            marginBottom: 16,
          }}
        >
          {/* Title + summary stats */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 20, flexWrap: 'wrap' }}>
            {loading ? (
              <SkeletonHeaderStats />
            ) : (
              <>
                <div>
                  <h2 style={{ fontSize: 14, fontWeight: 700, color: '#1a2332', margin: '0 0 2px' }}>
                    Automation Centre
                  </h2>
                  <p style={{ fontSize: 9, color: '#8994a2', margin: 0 }}>
                    {workflows.length} workflow{workflows.length !== 1 ? 's' : ''} registered
                    {failedCount > 0 && (
                      <span style={{ color: '#ef4444', fontWeight: 600, marginLeft: 6 }}>
                        · {failedCount} failed
                      </span>
                    )}
                    {pausedCount > 0 && (
                      <span style={{ color: '#f59e0b', fontWeight: 600, marginLeft: 6 }}>
                        · {pausedCount} paused
                      </span>
                    )}
                  </p>
                </div>

                {workflows.length > 0 && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <HealthScoreRing score={healthScore} />
                    <div>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 4,
                          fontSize: 10,
                          fontWeight: 700,
                          color: '#1a2332',
                        }}
                      >
                        <Activity size={11} />
                        System Health
                      </div>
                      <p style={{ fontSize: 8, color: '#8994a2', margin: '2px 0 0' }}>
                        Based on most recent runs
                      </p>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Actions */}
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={fetchWorkflows}
              disabled={loading}
              style={{
                display: 'flex', alignItems: 'center', gap: 4,
                padding: '6px 12px', borderRadius: 4, border: '1px solid #e2e8f0',
                background: '#f9fafb', color: '#4b5563', fontSize: 10, fontWeight: 600,
                cursor: loading ? 'not-allowed' : 'pointer', opacity: loading ? 0.6 : 1,
              }}
            >
              <RefreshCw size={11} className={loading ? 'animate-spin' : undefined} />
              Refresh
            </button>
            <button
              type="button"
              onClick={handleRunAll}
              disabled={runningAll || loading}
              style={{
                display: 'flex', alignItems: 'center', gap: 5,
                padding: '6px 14px', borderRadius: 4, border: 'none',
                background: runningAll ? '#d1fae5' : '#22c55e',
                color: runningAll ? '#065f46' : '#fff',
                fontSize: 10, fontWeight: 700,
                cursor: runningAll ? 'not-allowed' : 'pointer',
                opacity: runningAll ? 0.8 : 1,
              }}
            >
              <Play size={11} />
              {runningAll ? 'Running all…' : 'Run all'}
            </button>
            <button
              type="button"
              onClick={() => setShowStopModal(true)}
              disabled={loading}
              style={{
                display: 'flex', alignItems: 'center', gap: 6,
                padding: '6px 14px', borderRadius: 4, border: 'none',
                background: '#ef4444', color: '#fff', fontSize: 10, fontWeight: 700, cursor: 'pointer',
              }}
            >
              <Zap size={11} />
              Emergency Stop
            </button>
          </div>
        </div>

        {/* Category filter tabs */}
        {!loading && categories.length > 1 && (
          <div className="tab-row" style={{ marginBottom: 12, flexWrap: 'wrap', padding: '0 20px' }}>
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                className={`inventory-tab${categoryFilter === cat ? ' selected' : ''}`}
                onClick={() => setCategoryFilter(cat)}
              >
                {cat}
              </button>
            ))}
          </div>
        )}

        {/* Needs Attention banner */}
        {!loading && failedCount > 0 && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              background: '#fef2f2',
              border: '1px solid #fca5a5',
              borderRadius: 6,
              padding: '8px 12px',
              margin: '0 20px 12px',
              fontSize: 10,
              color: '#b91c1c',
              fontWeight: 600,
            }}
          >
            <AlertTriangle size={13} />
            {failedCount} workflow{failedCount !== 1 ? 's' : ''} need{failedCount === 1 ? 's' : ''} attention
            — check the rows highlighted below.
          </div>
        )}

        {/* ── Loading skeleton ─────────────────────────────────────── */}
        {loading && (
          <>
            {/* Skeleton tab strip */}
            <div style={{ display: 'flex', gap: 8, padding: '0 20px', marginBottom: 12 }}>
              {[80, 70, 90, 65].map((w) => (
                <div key={w} style={{ ...SHIMMER, height: 26, width: w, borderRadius: 4 }} />
              ))}
            </div>

            {/* Skeleton table header */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1.8fr 0.8fr 0.9fr 0.9fr 0.8fr 0.6fr 0.7fr',
                gap: 12,
                padding: '8px 20px',
                background: '#f8fafc',
                borderBottom: '1px solid #e2e8f0',
              }}
            >
              {['WORKFLOW', 'STATUS', 'LAST RUN', 'WHEN', 'DURATION', 'TRIGGER', 'ACTIONS'].map((h) => (
                <span key={h} style={{ fontSize: 9, fontWeight: 700, color: '#c4cdd6' }}>{h}</span>
              ))}
            </div>

            {/* Skeleton rows */}
            {Array.from({ length: 6 }).map((_, i) => (
              <SkeletonRow key={i} />
            ))}
          </>
        )}

        {/* ── Desktop table (hidden on small screens) ──────────────── */}
        {!loading && (
          <>
            {/* Hidden on mobile via inline media — the card grid takes over */}
            <div className="automation-table-wrap">
              <div className="data-table">
                <div
                  className="data-row data-head"
                  style={{ gridTemplateColumns: '1.8fr 0.8fr 0.9fr 0.9fr 0.8fr 0.6fr 0.7fr' }}
                >
                  <span>WORKFLOW</span>
                  <span>STATUS</span>
                  <span>LAST RUN</span>
                  <span>WHEN</span>
                  <span>DURATION</span>
                  <span>TRIGGER</span>
                  <span>ACTIONS</span>
                </div>

                {filtered.length === 0 && (
                  <div style={{ padding: '32px 16px', textAlign: 'center', color: '#8994a2', fontSize: 9 }}>
                    {workflows.length === 0 ? 'No workflows registered yet.' : 'No workflows in this category.'}
                  </div>
                )}

                {filtered.map((workflow) => (
                  <WorkflowRow
                    key={workflow.id}
                    workflow={workflow}
                    onTrigger={handleTrigger}
                    triggering={triggeringId === workflow.id}
                  />
                ))}
              </div>
            </div>

            {/* ── Mobile card grid (visible only on small screens) ──── */}
            <div className="automation-card-grid">
              {filtered.length === 0 && (
                <div style={{ padding: '24px 16px', textAlign: 'center', color: '#8994a2', fontSize: 9 }}>
                  {workflows.length === 0 ? 'No workflows registered yet.' : 'No workflows in this category.'}
                </div>
              )}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '0 16px 16px' }}>
                {filtered.map((workflow) => (
                  <WorkflowCard
                    key={workflow.id}
                    workflow={workflow}
                    onTrigger={handleTrigger}
                    triggering={triggeringId === workflow.id}
                  />
                ))}
              </div>
            </div>

            {/* Footer summary */}
            {filtered.length > 0 && (
              <div className="table-foot">
                <span>
                  {filtered.length} workflow{filtered.length !== 1 ? 's' : ''}
                  {categoryFilter !== 'All' ? ` in "${categoryFilter}"` : ''}
                </span>
                <span style={{ fontSize: 9, color: '#8994a2' }}>
                  Trigger any workflow manually or use Emergency Stop to pause all.
                </span>
              </div>
            )}
          </>
        )}
      </div>
    </>
  )
}
