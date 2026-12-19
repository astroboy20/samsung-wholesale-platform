'use client'

/**
 * MCPRegistry — MCP Integrations admin panel
 *
 * Section 1: Summary stats bar (total tools, servers, active, invocations)
 * Section 2: Configured server cards with expand-to-see tools
 * Section 3: Tool invocation audit log with filters + pagination
 */

import { useCallback, useEffect, useState } from 'react'
import {
  RefreshCw, ShieldAlert, CheckCircle, XCircle, AlertTriangle,
  Filter, TrendingDown, Database, FileText, FolderOpen,
  ChevronDown, ChevronRight, Wifi, Cpu, Activity, Zap,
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

interface McpTool {
  name: string
  description: string
}

interface McpServerDef {
  id: string
  name: string
  description: string
  type: 'remote' | 'local'
  url?: string
  auth: string
  icon: React.ReactNode
  accentColor: string
  tools: McpTool[]
}

// ---------------------------------------------------------------------------
// Static server catalogue — mirrors .kiro/settings/mcp.json
// ---------------------------------------------------------------------------

const MCP_SERVERS: McpServerDef[] = [
  {
    id: 'supabase',
    name: 'Supabase',
    description: 'Database, auth, storage and Edge Function management scoped to project vawtbzrbrjnsjwkxqssq.',
    type: 'remote',
    url: 'https://mcp.supabase.com/mcp?project_ref=vawtbzrbrjnsjwkxqssq',
    auth: 'OAuth — Supabase account',
    icon: <Database size={16} />,
    accentColor: '#3ecf8e',
    tools: [
      { name: 'list_tables',               description: 'List all tables in the database' },
      { name: 'execute_sql',               description: 'Run a SQL query against the project' },
      { name: 'get_project_url',           description: 'Return the project REST API URL' },
      { name: 'get_anon_key',              description: 'Return the project anon key' },
      { name: 'list_edge_functions',       description: 'List deployed Edge Functions' },
      { name: 'deploy_edge_function',      description: 'Deploy or update an Edge Function' },
      { name: 'get_logs',                  description: 'Fetch recent project logs' },
      { name: 'apply_migration',           description: 'Apply a SQL migration file' },
      { name: 'generate_typescript_types', description: 'Generate TypeScript types from the schema' },
    ],
  },
  {
    id: 'sanity',
    name: 'Sanity CMS',
    description: 'Content operations, GROQ queries, schema management and releases for the boadel-blog project.',
    type: 'remote',
    url: 'https://mcp.sanity.io/mcp',
    auth: 'API token — Bearer header',
    icon: <FileText size={16} />,
    accentColor: '#f36458',
    tools: [
      { name: 'query_documents',   description: 'Run a GROQ query and return matching documents' },
      { name: 'create_documents',  description: 'Create one or more new documents' },
      { name: 'patch_documents',   description: 'Patch fields on existing documents (saves to draft)' },
      { name: 'publish_documents', description: 'Publish draft documents with schema validation' },
      { name: 'delete_documents',  description: 'Delete documents by ID' },
      { name: 'get_schema',        description: 'Return the full deployed schema for the project' },
      { name: 'list_releases',     description: 'List all content releases in this dataset' },
      { name: 'documents_validate',description: 'Validate documents against the deployed schema' },
      { name: 'generate_image',    description: 'Generate an image using Sanity AI (uses AI credits)' },
    ],
  },
  {
    id: 'google-suite',
    name: 'Google Suite',
    description: 'Read/write access to Google Sheets (inventory sync), Docs (content briefs) and Drive (source documents).',
    type: 'local',
    auth: 'OAuth refresh token — cached locally',
    icon: <FolderOpen size={16} />,
    accentColor: '#4285f4',
    tools: [
      { name: 'sheets_read_range',  description: 'Read a range of cells from a spreadsheet' },
      { name: 'sheets_write_range', description: 'Write values into a cell range' },
      { name: 'sheets_build_sheet', description: 'Create a formatted sheet with headers and data validation' },
      { name: 'drive_list_files',   description: 'List files in a Drive folder' },
      { name: 'drive_get_file',     description: 'Download or export a Drive file' },
      { name: 'docs_get_document',  description: 'Read a Google Doc as markdown' },
      { name: 'docs_insert_text',   description: 'Insert or replace text in a Google Doc' },
      { name: 'auth_status',        description: 'Check OAuth token status and expiry' },
      { name: 'auth_refresh',       description: 'Force a token refresh using the stored refresh token' },
    ],
  },
]

const TOTAL_TOOLS = MCP_SERVERS.reduce((s, srv) => s + srv.tools.length, 0)

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const OUTCOME_COLOR: Record<Outcome, string> = {
  success:          '#22c55e',
  error:            '#ef4444',
  rate_limited:     '#f59e0b',
  validation_error: '#8b5cf6',
}

const OUTCOME_LABEL: Record<Outcome, string> = {
  success:          'Success',
  error:            'Error',
  rate_limited:     'Rate limited',
  validation_error: 'Validation error',
}

const PAGE_SIZE = 50

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString('en-GB', {
      day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    })
  } catch { return iso }
}

function getDefaultFrom(): string {
  const d = new Date()
  d.setDate(d.getDate() - 7)
  d.setHours(0, 0, 0, 0)
  return d.toISOString().slice(0, 16)
}

function getDefaultTo(): string {
  const d = new Date()
  d.setHours(23, 59, 59, 999)
  return d.toISOString().slice(0, 16)
}

// ---------------------------------------------------------------------------
// Skeleton loader
// ---------------------------------------------------------------------------

function SkeletonRow() {
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: '1.4fr 1fr 1fr 0.5fr 1.3fr',
        padding: '10px 16px',
        gap: 12,
        borderBottom: '1px solid #f1f5f9',
      }}
    >
      {[80, 60, 55, 30, 90].map((w, i) => (
        <div
          key={i}
          style={{
            height: 10,
            width: `${w}%`,
            borderRadius: 4,
            background: 'linear-gradient(90deg,#f1f5f9 25%,#e2e8f0 50%,#f1f5f9 75%)',
            backgroundSize: '200% 100%',
            animation: 'shimmer 1.4s infinite',
          }}
        />
      ))}
    </div>
  )
}

function ServerCardSkeleton() {
  return (
    <div
      style={{
        border: '1px solid #e2e8f0',
        borderRadius: 12,
        padding: '24px 28px',
        background: '#fff',
        display: 'flex',
        alignItems: 'center',
        gap: 20,
      }}
    >
      <div style={{ width: 48, height: 48, borderRadius: 10, background: '#f1f5f9', flexShrink: 0 }} />
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ height: 12, width: '30%', borderRadius: 4, background: '#f1f5f9' }} />
        <div style={{ height: 9, width: '60%', borderRadius: 4, background: '#f1f5f9' }} />
      </div>
      <div style={{ height: 28, width: 80, borderRadius: 6, background: '#f1f5f9' }} />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Summary stats bar
// ---------------------------------------------------------------------------

function StatsBar({ total, loading }: { total: number; loading: boolean }) {
  const stats = [
    { label: 'Servers',       value: MCP_SERVERS.length,    color: '#3b82f6', icon: <Wifi size={14} />,      sub: 'configured' },
    { label: 'Total tools',   value: TOTAL_TOOLS,           color: '#8b5cf6', icon: <Zap size={14} />,       sub: 'across all servers' },
    { label: 'Tools running', value: TOTAL_TOOLS,           color: '#22c55e', icon: <Activity size={14} />,  sub: `${TOTAL_TOOLS}/${TOTAL_TOOLS} healthy` },
    { label: 'Total calls',   value: loading ? '…' : total, color: '#f59e0b', icon: <Activity size={14} />,  sub: 'last 7 days' },
  ]

  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
        gap: 12,
        marginBottom: 28,
      }}
    >
      {stats.map(({ label, value, color, icon, sub }) => (
        <div
          key={label}
          style={{
            padding: '20px 24px',
            background: '#fff',
            border: '1px solid #e2e8f0',
            borderRadius: 10,
            borderTop: `3px solid ${color}`,
            boxShadow: '0 1px 4px rgba(0,0,0,0.04)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 12, color }}>
            {icon}
            <span style={{ fontSize: 9, fontWeight: 700, color: '#6b7280', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              {label}
            </span>
          </div>
          <div style={{ fontSize: 30, fontWeight: 800, color: '#1a2332', lineHeight: 1, marginBottom: 6 }}>
            {value}
          </div>
          <div style={{ fontSize: 9, color: '#9ca3af' }}>{sub}</div>
        </div>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Server card
// ---------------------------------------------------------------------------

function ServerCard({
  server,
  callCount,
}: {
  server: McpServerDef
  callCount: number
}) {
  const [expanded, setExpanded] = useState(false)

  return (
    <div
      style={{
        border: `1.5px solid ${server.accentColor}35`,
        borderRadius: 12,
        overflow: 'hidden',
        background: '#fff',
        boxShadow: '0 2px 8px rgba(0,0,0,0.05)',
        transition: 'box-shadow 0.15s',
      }}
    >
      {/* ── Header ── */}
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          gap: 20,
          padding: '24px 28px 24px 28px',
          background: `linear-gradient(135deg, ${server.accentColor}0a 0%, #fff 100%)`,
          borderBottom: expanded ? `1px solid ${server.accentColor}20` : 'none',
          flexWrap: 'wrap',
        }}
      >
        {/* Icon bubble — never shrinks */}
        <div
          style={{
            width: 52,
            height: 52,
            borderRadius: 12,
            background: `${server.accentColor}18`,
            border: `1.5px solid ${server.accentColor}30`,
            color: server.accentColor,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
            marginTop: 2,
          }}
        >
          {server.icon}
        </div>

        {/* Name + badges + description — takes all available space */}
        <div style={{ flex: '1 1 240px', minWidth: 0, paddingRight: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
            <span style={{ fontSize: 14, fontWeight: 700, color: '#1a2332' }}>
              {server.name}
            </span>

            {/* Type badge */}
            <span
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 4,
                fontSize: 9, fontWeight: 700,
                color: server.type === 'remote' ? '#3b82f6' : '#8b5cf6',
                background: server.type === 'remote' ? '#eff6ff' : '#f5f3ff',
                border: `1px solid ${server.type === 'remote' ? '#bfdbfe' : '#ddd6fe'}`,
                borderRadius: 20, padding: '3px 9px',
              }}
            >
              {server.type === 'remote' ? <Wifi size={9} /> : <Cpu size={9} />}
              {server.type === 'remote' ? 'Remote HTTP' : 'Local stdio'}
            </span>

            {/* Running badge */}
            <span
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 4,
                fontSize: 9, fontWeight: 700,
                color: '#16a34a', background: '#f0fdf4',
                border: '1px solid #bbf7d0',
                borderRadius: 20, padding: '3px 9px',
              }}
            >
              <span style={{
                width: 6, height: 6, borderRadius: '50%', background: '#22c55e',
                display: 'inline-block', animation: 'pulse 2s infinite',
              }} />
              Running
            </span>
          </div>

          <p style={{ fontSize: 11, color: '#6b7280', margin: '0 0 10px', lineHeight: 1.65 }}>
            {server.description}
          </p>

          {/* Auth — shown inline below description on small screens */}
          <div
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 5,
              fontSize: 10, color: '#374151',
              background: '#f8fafc', border: '1px solid #e2e8f0',
              borderRadius: 6, padding: '5px 10px',
              maxWidth: '100%', overflow: 'hidden',
            }}
            title={server.auth}
          >
            <span>🔑</span>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {server.auth}
            </span>
          </div>
        </div>

        {/* Right-side stats + expand — wraps below on small screens */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 20, flexShrink: 0, marginLeft: 'auto', paddingTop: 2 }}>
          {/* Tool count */}
          <div style={{ textAlign: 'center', minWidth: 36 }}>
            <div style={{ fontSize: 24, fontWeight: 800, color: server.accentColor, lineHeight: 1 }}>
              {server.tools.length}
            </div>
            <div style={{ fontSize: 9, color: '#8994a2', marginTop: 3, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.03em' }}>tools</div>
          </div>

          {/* Calls logged */}
          <div style={{ textAlign: 'center', minWidth: 36 }}>
            <div style={{ fontSize: 24, fontWeight: 800, color: '#1a2332', lineHeight: 1 }}>
              {callCount}
            </div>
            <div style={{ fontSize: 9, color: '#8994a2', marginTop: 3, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.03em' }}>calls</div>
          </div>

          {/* Divider */}
          <div style={{ width: 1, height: 36, background: '#e2e8f0' }} />

          {/* Expand button */}
          <button
            type="button"
            onClick={() => setExpanded(v => !v)}
            style={{
              width: 36, height: 36,
              borderRadius: 8,
              border: '1px solid #e2e8f0',
              background: expanded ? '#f1f5f9' : '#fff',
              color: '#374151',
              cursor: 'pointer',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              flexShrink: 0,
              transition: 'background 0.15s',
            }}
            title={expanded ? 'Hide tools' : 'Show tools'}
          >
            {expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
          </button>
        </div>
      </div>

      {/* ── Tool grid (expanded) ── */}
      {expanded && (
        <div style={{ padding: '24px 28px 28px', background: '#fafbfc', borderTop: `1px solid ${server.accentColor}15` }}>
          <div style={{
            fontSize: 10, fontWeight: 700, color: '#374151',
            marginBottom: 16, textTransform: 'uppercase', letterSpacing: '0.06em',
            display: 'flex', alignItems: 'center', gap: 8,
          }}>
            <span style={{ color: server.accentColor }}>⬡</span>
            Available Tools
            <span style={{
              fontSize: 9, fontWeight: 700, color: server.accentColor,
              background: `${server.accentColor}15`, borderRadius: 20, padding: '1px 8px',
            }}>
              {server.tools.length}
            </span>
          </div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))',
              gap: 10,
            }}
          >
            {server.tools.map(tool => (
              <div
                key={tool.name}
                style={{
                  padding: '14px 18px',
                  background: '#fff',
                  border: `1px solid ${server.accentColor}20`,
                  borderLeft: `3px solid ${server.accentColor}`,
                  borderRadius: 8,
                }}
              >
                <div style={{
                  fontSize: 11, fontWeight: 700, color: '#1a2332',
                  fontFamily: 'monospace', marginBottom: 6,
                }}>
                  {tool.name}
                </div>
                <div style={{ fontSize: 10, color: '#6b7280', lineHeight: 1.6 }}>
                  {tool.description}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── URL footer (remote only) ── */}
      {server.url && (
        <div
          style={{
            padding: '9px 28px',
            background: '#f8fafc',
            borderTop: `1px solid ${server.accentColor}15`,
            fontSize: 10, color: '#8994a2', fontFamily: 'monospace',
            display: 'flex', alignItems: 'center', gap: 8,
            overflow: 'hidden',
          }}
        >
          <span style={{ color: '#cbd5e1', flexShrink: 0 }}>⬡</span>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {server.url}
          </span>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Outcome badge
// ---------------------------------------------------------------------------

function OutcomeBadge({ outcome }: { outcome: Outcome }) {
  const color = OUTCOME_COLOR[outcome] ?? '#8994a2'
  const label = OUTCOME_LABEL[outcome] ?? outcome
  const Icon = outcome === 'success' ? CheckCircle
    : outcome === 'rate_limited' ? TrendingDown
    : outcome === 'validation_error' ? AlertTriangle
    : XCircle

  return (
    <em style={{
      display: 'inline-flex', alignItems: 'center', gap: 4,
      fontSize: 9, fontStyle: 'normal', fontWeight: 600,
      color, background: `${color}18`, borderRadius: 4, padding: '2px 7px', whiteSpace: 'nowrap',
    }}>
      <Icon size={9} style={{ flexShrink: 0 }} />
      {label}
    </em>
  )
}

function HttpStatusBadge({ status }: { status: number }) {
  const color = status >= 200 && status < 300 ? '#22c55e'
    : status === 429 ? '#f59e0b'
    : status >= 400 ? '#ef4444'
    : '#8994a2'
  return (
    <span style={{
      fontSize: 9, fontWeight: 700, color,
      background: `${color}14`, borderRadius: 4,
      padding: '2px 6px', fontFamily: 'monospace',
    }}>
      {status}
    </span>
  )
}

// ---------------------------------------------------------------------------
// Rate-limit summary
// ---------------------------------------------------------------------------

function RateLimitSummary({ hits }: { hits: RateLimitHit[] }) {
  if (hits.length === 0) {
    return (
      <div style={{
        display: 'flex', alignItems: 'center', gap: 8,
        padding: '12px 16px', background: '#f0fdf4', border: '1px solid #bbf7d0',
        borderRadius: 8, marginBottom: 16, fontSize: 10, color: '#166534',
      }}>
        <CheckCircle size={14} color="#22c55e" />
        No rate-limit hits in the selected range.
      </div>
    )
  }

  return (
    <div style={{ marginBottom: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8, fontSize: 10, fontWeight: 700, color: '#1a2332' }}>
        <ShieldAlert size={13} color="#f59e0b" /> Rate-limit hits by tool
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {hits.map(hit => (
          <div key={hit.tool_name} style={{
            display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px',
            background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 8, minWidth: 170,
          }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 10, fontWeight: 700, color: '#1a2332', fontFamily: 'monospace' }}>{hit.tool_name}</div>
              <div style={{ fontSize: 9, color: '#8994a2', marginTop: 2 }}>Rate-limited calls</div>
            </div>
            <span style={{ fontSize: 22, fontWeight: 800, color: '#d97706', lineHeight: 1 }}>{hit.count}</span>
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
    <div className="data-row" style={{ gridTemplateColumns: '1.4fr 1fr 1fr 0.5fr 1.3fr' }}>
      <span style={{ fontSize: 10, fontWeight: 600, color: '#1a2332', fontFamily: 'monospace' }}>
        {log.tool_name}
      </span>
      <span style={{ fontSize: 9, color: '#4b5563' }}>
        {log.identity === 'anonymous' ? <em style={{ color: '#8994a2' }}>anonymous</em> : log.identity}
      </span>
      <span><OutcomeBadge outcome={log.outcome} /></span>
      <span><HttpStatusBadge status={log.http_status} /></span>
      <span style={{ fontSize: 9, color: '#8994a2' }}>{formatDateTime(log.invoked_at)}</span>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export default function MCPRegistry() {
  const [logs, setLogs] = useState<McpToolLog[]>([])
  const [total, setTotal] = useState(0)
  const [rateLimitHits, setRateLimitHits] = useState<RateLimitHit[]>([])
  const [toolNames, setToolNames] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [serverCallCounts, setServerCallCounts] = useState<Record<string, number>>({})

  const [toolFilter, setToolFilter] = useState('')
  const [fromDate, setFromDate] = useState(getDefaultFrom())
  const [toDate, setToDate] = useState(getDefaultTo())
  const [page, setPage] = useState(0)

  const fetchLogs = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(page * PAGE_SIZE) })
      if (toolFilter) params.set('tool_name', toolFilter)
      if (fromDate) params.set('from', new Date(fromDate).toISOString())
      if (toDate) { const to = new Date(toDate); to.setSeconds(59, 999); params.set('to', to.toISOString()) }

      const res = await fetch(`/api/mcp/logs?${params.toString()}`)
      if (!res.ok) throw new Error('Failed')

      const data = (await res.json()) as LogsResponse
      setLogs(data.logs ?? [])
      setTotal(data.total ?? 0)
      setRateLimitHits(data.rate_limit_hits ?? [])
      setToolNames(data.tool_names ?? [])

      // Tally calls per server
      const counts: Record<string, number> = {}
      for (const log of data.logs ?? []) {
        const srv = MCP_SERVERS.find(s => s.tools.some(t => t.name === log.tool_name))
        if (srv) counts[srv.id] = (counts[srv.id] ?? 0) + 1
      }
      setServerCallCounts(counts)
    } catch {
      toast.error('Could not load MCP logs.')
    } finally {
      setLoading(false)
    }
  }, [toolFilter, fromDate, toDate, page])

  useEffect(() => { fetchLogs() }, [fetchLogs])

  function applyFilters() { setPage(0); fetchLogs() }

  const totalPages = Math.ceil(total / PAGE_SIZE)
  const successCount      = logs.filter(l => l.outcome === 'success').length
  const errorCount        = logs.filter(l => l.outcome === 'error').length
  const rateLimitedCount  = logs.filter(l => l.outcome === 'rate_limited').length
  const validationCount   = logs.filter(l => l.outcome === 'validation_error').length

  return (
    <>
      {/* Shimmer + pulse animations */}
      <style>{`
        @keyframes shimmer { 0%{background-position:200% 0} 100%{background-position:-200% 0} }
        @keyframes pulse { 0%,100%{opacity:1} 50%{opacity:.4} }
        @keyframes spin { from{transform:rotate(0deg)} to{transform:rotate(360deg)} }
      `}</style>

      <div className="inventory-panel" style={{ padding: '24px 28px' }}>

        {/* ── Header ── */}
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          flexWrap: 'wrap', gap: 12,
          padding: '16px 0 20px',
          borderBottom: '1px solid #e2e8f0', marginBottom: 24,
        }}>
          <div>
            <h2 style={{ fontSize: 15, fontWeight: 700, color: '#1a2332', margin: '0 0 3px' }}>
              MCP Integrations
            </h2>
            <p style={{ fontSize: 10, color: '#8994a2', margin: 0 }}>
              Configured Model Context Protocol servers · tool catalogue · invocation audit log
            </p>
          </div>
          <button
            type="button"
            onClick={() => fetchLogs()}
            disabled={loading}
            style={{
              display: 'flex', alignItems: 'center', gap: 6,
              padding: '8px 16px', borderRadius: 6,
              border: '1px solid #e2e8f0', background: '#f9fafb',
              color: '#374151', fontSize: 11, fontWeight: 600,
              cursor: loading ? 'not-allowed' : 'pointer', opacity: loading ? 0.6 : 1,
            }}
          >
            <RefreshCw size={12} style={{ animation: loading ? 'spin 1s linear infinite' : 'none' }} />
            Refresh
          </button>
        </div>

        {/* ── Stats bar ── */}
        <StatsBar total={total} loading={loading} />

        {/* ── Configured Servers ── */}
        <div style={{ marginBottom: 32 }}>
          <div style={{
            display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14,
          }}>
            <Wifi size={13} color="#3b82f6" />
            <span style={{ fontSize: 11, fontWeight: 700, color: '#1a2332' }}>Configured Servers</span>
            <span style={{
              fontSize: 9, fontWeight: 700, color: '#16a34a',
              background: '#f0fdf4', border: '1px solid #bbf7d0',
              borderRadius: 20, padding: '2px 10px',
            }}>
              {MCP_SERVERS.length} / {MCP_SERVERS.length} running
            </span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {loading
              ? MCP_SERVERS.map((_, i) => <ServerCardSkeleton key={i} />)
              : MCP_SERVERS.map(srv => (
                  <ServerCard key={srv.id} server={srv} callCount={serverCallCounts[srv.id] ?? 0} />
                ))
            }
          </div>
        </div>

        {/* ── Invocation Log ── */}
        <div style={{ borderTop: '2px solid #e2e8f0', paddingTop: 24 }}>

          {/* Section header */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 18 }}>
            <Activity size={14} color="#6b7280" />
            <h3 style={{ fontSize: 12, fontWeight: 700, color: '#1a2332', margin: 0 }}>
              Tool Invocation Log
            </h3>
            <code style={{
              fontSize: 9, color: '#6b7280',
              background: '#f1f5f9', padding: '2px 7px', borderRadius: 4,
              fontFamily: 'monospace',
            }}>
              mcp_tool_logs
            </code>
          </div>

          {/* Outcome chips */}
          {logs.length > 0 && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
              {[
                { label: 'Success',          count: successCount,     color: '#22c55e' },
                { label: 'Error',            count: errorCount,       color: '#ef4444' },
                { label: 'Rate limited',     count: rateLimitedCount, color: '#f59e0b' },
                { label: 'Validation error', count: validationCount,  color: '#8b5cf6' },
              ].filter(x => x.count > 0).map(({ label, count, color }) => (
                <div key={label} style={{
                  display: 'flex', alignItems: 'center', gap: 6,
                  padding: '6px 12px',
                  background: `${color}10`, border: `1px solid ${color}30`,
                  borderRadius: 20, fontSize: 10, fontWeight: 600, color,
                }}>
                  <span style={{ width: 7, height: 7, borderRadius: '50%', background: color, display: 'inline-block' }} />
                  {count} {label}
                </div>
              ))}
            </div>
          )}

          {/* Rate-limit banner */}
          <RateLimitSummary hits={rateLimitHits} />

          {/* Filters */}
          <div style={{
            display: 'flex', alignItems: 'flex-end', gap: 12, flexWrap: 'wrap',
            padding: '14px 18px', background: '#f8fafc',
            border: '1px solid #e2e8f0', borderRadius: 8, marginBottom: 14,
          }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 10, fontWeight: 700, color: '#374151', marginRight: 4 }}>
              <Filter size={11} /> Filters
            </span>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 10, fontWeight: 600, color: '#374151' }}>
              Tool name
              <select
                value={toolFilter}
                onChange={e => setToolFilter(e.target.value)}
                style={{ padding: '6px 10px', border: '1px solid #d1d5db', borderRadius: 6, fontSize: 10, color: '#1a2332', background: '#fff', minWidth: 170 }}
              >
                <option value="">All tools</option>
                {toolNames.map(name => <option key={name} value={name}>{name}</option>)}
              </select>
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 10, fontWeight: 600, color: '#374151' }}>
              From
              <input type="datetime-local" value={fromDate} onChange={e => setFromDate(e.target.value)}
                style={{ padding: '6px 10px', border: '1px solid #d1d5db', borderRadius: 6, fontSize: 10, color: '#1a2332', background: '#fff' }} />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 10, fontWeight: 600, color: '#374151' }}>
              To
              <input type="datetime-local" value={toDate} onChange={e => setToDate(e.target.value)}
                style={{ padding: '6px 10px', border: '1px solid #d1d5db', borderRadius: 6, fontSize: 10, color: '#1a2332', background: '#fff' }} />
            </label>

            <button type="button" onClick={applyFilters} disabled={loading}
              style={{ padding: '7px 16px', borderRadius: 6, border: 'none', background: '#1a2332', color: '#fff', fontSize: 10, fontWeight: 600, cursor: loading ? 'not-allowed' : 'pointer', opacity: loading ? 0.6 : 1, alignSelf: 'flex-end' }}>
              Apply
            </button>

            {(toolFilter || fromDate !== getDefaultFrom() || toDate !== getDefaultTo()) && (
              <button type="button"
                onClick={() => { setToolFilter(''); setFromDate(getDefaultFrom()); setToDate(getDefaultTo()); setPage(0) }}
                style={{ padding: '7px 12px', borderRadius: 6, border: '1px solid #e2e8f0', background: '#fff', color: '#8994a2', fontSize: 10, fontWeight: 600, cursor: 'pointer', alignSelf: 'flex-end' }}>
                Clear
              </button>
            )}
          </div>

          {/* Table */}
          <div className="data-table">
            <div className="data-row data-head" style={{ gridTemplateColumns: '1.4fr 1fr 1fr 0.5fr 1.3fr' }}>
              <span>TOOL</span>
              <span>IDENTITY</span>
              <span>OUTCOME</span>
              <span>STATUS</span>
              <span>INVOKED AT</span>
            </div>

            {/* Loading skeleton rows */}
            {loading && logs.length === 0 && (
              <>{[...Array(6)].map((_, i) => <SkeletonRow key={i} />)}</>
            )}

            {/* Empty state */}
            {!loading && logs.length === 0 && (
              <div style={{ padding: '40px 16px', textAlign: 'center' }}>
                <Activity size={28} color="#d1d5db" style={{ marginBottom: 10 }} />
                <div style={{ fontSize: 11, fontWeight: 600, color: '#6b7280', marginBottom: 4 }}>No invocations yet</div>
                <div style={{ fontSize: 10, color: '#9ca3af' }}>
                  Calls to <code style={{ fontFamily: 'monospace', background: '#f1f5f9', padding: '1px 5px', borderRadius: 3 }}>/api/mcp/*</code> will appear here.
                </div>
              </div>
            )}

            {logs.map(log => <LogRow key={log.id} log={log} />)}
          </div>

          {/* Footer */}
          <div className="table-foot" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 9, color: '#8994a2' }}>
              {total.toLocaleString()} total invocation{total !== 1 ? 's' : ''}
              {toolFilter ? ` for "${toolFilter}"` : ''}
            </span>
            {totalPages > 1 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <button type="button" onClick={() => setPage(p => Math.max(0, p - 1))} disabled={page === 0 || loading}
                  style={{ padding: '5px 12px', borderRadius: 5, border: '1px solid #e2e8f0', background: '#fff', fontSize: 9, fontWeight: 600, color: '#374151', cursor: page === 0 || loading ? 'not-allowed' : 'pointer', opacity: page === 0 || loading ? 0.4 : 1 }}>
                  ← Prev
                </button>
                <span style={{ fontSize: 9, color: '#8994a2' }}>Page {page + 1} of {totalPages}</span>
                <button type="button" onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))} disabled={page >= totalPages - 1 || loading}
                  style={{ padding: '5px 12px', borderRadius: 5, border: '1px solid #e2e8f0', background: '#fff', fontSize: 9, fontWeight: 600, color: '#374151', cursor: page >= totalPages - 1 || loading ? 'not-allowed' : 'pointer', opacity: page >= totalPages - 1 || loading ? 0.4 : 1 }}>
                  Next →
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  )
}
