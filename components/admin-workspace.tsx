'use client'

import React, { useState, useEffect, useCallback, useRef } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { usePathname, useRouter } from 'next/navigation'
import { toast } from 'sonner'
import {
  Activity, ArrowDownRight, ArrowRight, ArrowUpRight, BarChart3, Bell,
  Boxes, ChevronDown, CircleHelp, FileText, Gauge, History, LayoutDashboard,
  LogOut, Menu, MoreHorizontal, Pause, Play, Plus, Search, Settings, ShieldAlert,
  ShoppingBag, Users, X,
} from 'lucide-react'
import RealtimeToast from '@/components/admin/RealtimeToast'
import { getSupabaseBrowserClient } from '@/lib/supabase/browser'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface SummaryMetrics {
  inventory: { total_units: number; total_skus: number; low_stock_count: number }
  enquiries: { total: number; new_count: number; this_week: number }
  quotations: { pending: number }
  orders: { active: number; this_week: number }
  content: { published: number; scheduled: number }
}

interface WorkflowRow {
  id: string; name: string; trigger_type: string; category: string
  cron_expression: string | null; status: string; is_paused: boolean
  last_run_at: string | null; last_run_duration_ms: number | null
  last_run_status: string | null; last_run_error: string | null
}

interface Notification {
  id: string
  message: string
  timestamp: Date
  read: boolean
}

// ---------------------------------------------------------------------------
// Nav groups
// ---------------------------------------------------------------------------

const groups = [
  { label: 'OVERVIEW', links: [['Dashboard', '/admin', LayoutDashboard]] },
  {
    label: 'BUSINESS', links: [
      ['Inventory', '/admin/inventory', Boxes],
      ['Stock intake', '/admin/stock-intake', ArrowDownRight],
      ['Buyers', '/admin/buyers', Users],
      ['Enquiries', '/admin/enquiries', Bell],
      ['Quotations', '/admin/quotations', FileText],
    ],
  },
  {
    label: 'MARKETING', links: [
      ['Content studio', '/admin/content', FileText],
      ['SEO & AEO', '/admin/seo', Search],
      ['Analytics', '/admin/analytics', BarChart3],
    ],
  },
  {
    label: 'AUTOMATION', links: [
      ['Automation centre', '/admin/automation', Gauge],
      ['MCP integrations', '/admin/mcp', Activity],
      ['Workflow history', '/admin/automation?view=history', History],
    ],
  },
  {
    label: 'ADMINISTRATION', links: [
      ['Settings', '/admin/settings', Settings],
      ['Users & permissions', '/admin/settings?tab=users', Users],
      ['Audit logs', '/admin/settings?tab=audit', ShieldAlert],
    ],
  },
] as const

// ---------------------------------------------------------------------------
// Page titles
// ---------------------------------------------------------------------------

const titles: Record<string, [string, string]> = {
  overview: ['Dashboard', 'Here\u2019s the business at a glance.'],
  inventory: ['Inventory', 'Manage live stock by model, grade and intake batch.'],
  'stock-intake': ['Stock intake', 'Receive new batches and reconcile available quantities.'],
  buyers: ['Buyers', 'Business accounts, purchase history and relationship status.'],
  enquiries: ['Enquiries', 'Incoming wholesale requests and qualification status.'],
  quotations: ['Quotations', 'Pricing requests, quote versions and follow-up status.'],
  orders: ['Orders', 'Track confirmed orders and stock allocation.'],
  payments: ['Payments', 'Verified payments and outstanding balances.'],
  fulfilment: ['Fulfilment', 'Dispatch progress and delivery coordination.'],
  content: ['Content studio', 'Autonomous content production, review and publishing.'],
  seo: ['SEO & AEO', 'Search health, topic coverage and content opportunities.'],
  analytics: ['Analytics', 'Commercial performance across the acquisition journey.'],
  automation: ['Automation centre', 'Monitor and control the workflows that run the business.'],
  mcp: ['MCP integrations', 'Approved tools, clients and secure access.'],
  settings: ['Settings', 'Business rules and platform configuration.'],
  'settings/users': ['Users & permissions', 'Staff access and role configuration.'],
  'settings/audit': ['Audit logs', 'A record of consequential business and system actions.'],
  'automation/history': ['Workflow history', 'Recent workflow executions and outcomes.'],
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function Metric({ label, value, change, detail }: { label: string; value: string; change?: string; detail: string }) {
  return (
    <div className="metric">
      <span>{label}</span>
      <strong>{value}</strong>
      <div>
        {change && <b><ArrowUpRight size={13} />{change}</b>}
        <small>{detail}</small>
      </div>
    </div>
  )
}

function getLiveDate(): string {
  return new Date().toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).toUpperCase()
}

function getGreeting(name: string): string {
  const hour = new Date().getHours()
  const salutation = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
  const first = name.split(' ')[0]
  return `${salutation}, ${first}.`
}

// ---------------------------------------------------------------------------
// Skeleton shimmer primitive
// ---------------------------------------------------------------------------

function Skeleton({ w = '100%', h = 14, radius = 4, style }: {
  w?: string | number
  h?: number
  radius?: number
  style?: React.CSSProperties
}) {
  return (
    <span style={{
      display: 'block',
      width: w,
      height: h,
      borderRadius: radius,
      background: 'linear-gradient(90deg, #eef1f5 25%, #e2e6ec 50%, #eef1f5 75%)',
      backgroundSize: '200% 100%',
      animation: 'skeleton-shimmer 1.4s ease-in-out infinite',
      flexShrink: 0,
      ...style,
    }} />
  )
}

function MetricSkeleton() {
  return (
    <div className="metric">
      <Skeleton w="60%" h={11} />
      <Skeleton w="45%" h={28} style={{ marginTop: 8, borderRadius: 6 }} />
      <div style={{ marginTop: 8 }}>
        <Skeleton w="70%" h={11} />
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface AdminWorkspaceProps {
  section: string
  children?: React.ReactNode
  adminName: string
  adminInitials: string
  adminRole: string
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function AdminWorkspace({
  section,
  children,
  adminName,
  adminInitials,
  adminRole,
}: AdminWorkspaceProps) {
  const [collapsed, setCollapsed] = useState(false)
  const router = useRouter()
  const [showUserMenu, setShowUserMenu] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  const userMenuRef = useRef<HTMLDivElement>(null)

  // Close user menu on outside click
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setShowUserMenu(false)
      }
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [])

  async function handleLogout() {
    setLoggingOut(true)
    try {
      const supabase = getSupabaseBrowserClient()
      await supabase.auth.signOut()
      router.push('/admin/login')
    } catch {
      toast.error('Logout failed — please try again')
      setLoggingOut(false)
    }
  }
  const [mobileOpen, setMobileOpen] = useState(false)
  const [paused, setPaused] = useState(false)
  const [liveDate, setLiveDate] = useState('')
  const [showNotifications, setShowNotifications] = useState(false)
  const [notifications, setNotifications] = useState<Notification[]>([])
  const [newEnquiryCount, setNewEnquiryCount] = useState<number>(0)

  // Overview data
  const [summaryMetrics, setSummaryMetrics] = useState<SummaryMetrics | null>(null)
  const [liveWorkflows, setLiveWorkflows] = useState<WorkflowRow[]>([])
  const [metricsLoading, setMetricsLoading] = useState(false)
  const [workflowsLoading, setWorkflowsLoading] = useState(false)
  const [notificationsLoading, setNotificationsLoading] = useState(false)
  // Keep for backwards compat — true while either metrics or workflows is loading
  const dataLoading = metricsLoading || workflowsLoading

  // Use live pathname so nav active state and section update on every client navigation
  const pathname = usePathname()
  const selected = (pathname ?? '').replace(/^\/admin\/?/, '') || 'overview'
  const title = titles[selected] || titles[selected.split('/')[0]] || ['Workspace', 'Business operations and configuration.']
  const isOverview = selected === 'overview'
  const isAutomation = selected.startsWith('automation')

  // ---------------------------------------------------------------------------
  // Live date — set once on mount (avoids SSR hydration mismatch)
  // ---------------------------------------------------------------------------
  useEffect(() => {
    setLiveDate(getLiveDate())
  }, [])

  // ---------------------------------------------------------------------------
  // Mobile sidebar / scroll lock
  // ---------------------------------------------------------------------------
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)')
    const handler = (e: MediaQueryListEvent) => { if (e.matches) setMobileOpen(false) }
    mq.addEventListener('change', handler)
    return () => mq.removeEventListener('change', handler)
  }, [])

  useEffect(() => {
    document.body.style.overflow = mobileOpen ? 'hidden' : ''
    return () => { document.body.style.overflow = '' }
  }, [mobileOpen])

  // ---------------------------------------------------------------------------
  // Real-time notifications via Supabase channel
  // ---------------------------------------------------------------------------
  const addNotification = useCallback((message: string) => {
    const note: Notification = {
      id: crypto.randomUUID(),
      message,
      timestamp: new Date(),
      read: false,
    }
    setNotifications(prev => [note, ...prev].slice(0, 20))
  }, [])

  useEffect(() => {
    const supabase = getSupabaseBrowserClient()

    const channel = supabase
      .channel('workspace-notifications')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'enquiries' }, (payload) => {
        const { full_name, business_name } = payload.new as { full_name?: string; business_name?: string }
        const msg = `New enquiry — ${full_name ?? 'Unknown'} from ${business_name ?? 'Unknown'}`
        addNotification(msg)
        setNewEnquiryCount(c => c + 1)
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'quotations' }, (payload) => {
        const updated = payload.new as { status?: string; reference?: string }
        if (updated.status === 'Accepted') {
          addNotification(`Quotation accepted — ${updated.reference ?? 'Unknown'}`)
        }
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'workflow_runs' }, (payload) => {
        const updated = payload.new as { status?: string }
        if (updated.status === 'Failed') {
          addNotification('Workflow failed — check the Automation centre')
        }
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'devices' }, (payload) => {
        const updated = payload.new as { status?: string; model?: string; storage_capacity?: string }
        if (updated.status === 'Low Stock') {
          addNotification(`Low stock — ${updated.model ?? 'Unknown'} ${updated.storage_capacity ?? ''}`)
        }
      })
      .subscribe()

    return () => { supabase.removeChannel(channel) }
  }, [addNotification])

  // ---------------------------------------------------------------------------
  // Fetch recent enquiries on mount to populate notifications panel + badge
  // ---------------------------------------------------------------------------
  useEffect(() => {
    setNotificationsLoading(true)
    fetch('/api/enquiries?limit=20')
      .then(r => r.ok ? r.json() : null)
      .then(data => {
        if (!data) return
        const rows: Array<{ full_name?: string; business_name?: string; submitted_at?: string }> =
          Array.isArray(data?.enquiries) ? data.enquiries : []

        // Populate the notifications panel with existing enquiries, keeping any
        // real-time arrivals that may have been prepended since mount
        if (rows.length > 0) {
          const preloaded: Notification[] = rows.map(row => ({
            id: crypto.randomUUID(),
            message: `Enquiry — ${row.full_name ?? 'Unknown'} from ${row.business_name ?? 'Unknown'}`,
            timestamp: row.submitted_at ? new Date(row.submitted_at) : new Date(),
            read: true, // pre-existing — don't ring the bell
          }))
          // Merge: keep any unread real-time ones at the top, append history
          setNotifications(prev => {
            const realtime = prev.filter(n => !n.read)
            return [...realtime, ...preloaded].slice(0, 20)
          })
        }

        // Badge: total enquiry count (all statuses)
        if (data?.total != null) setNewEnquiryCount(data.total)
        else if (Array.isArray(data?.enquiries)) setNewEnquiryCount(data.enquiries.length)
      })
      .catch(() => {/* silent */})
      .finally(() => setNotificationsLoading(false))
  }, [])

  // ---------------------------------------------------------------------------
  // Overview data fetch
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (!isOverview) return
    setMetricsLoading(true)
    setWorkflowsLoading(true)

    fetch('/api/analytics?summary=true')
      .then(r => r.ok ? r.json() : null)
      .then(summary => { if (summary) setSummaryMetrics(summary) })
      .catch(console.error)
      .finally(() => setMetricsLoading(false))

    fetch('/api/automation/workflows')
      .then(r => r.ok ? r.json() : { workflows: [] })
      .then(wf => { if (wf?.workflows) setLiveWorkflows(wf.workflows.slice(0, 5)) })
      .catch(console.error)
      .finally(() => setWorkflowsLoading(false))
  }, [isOverview])

  // ---------------------------------------------------------------------------
  // Derived
  // ---------------------------------------------------------------------------
  const unreadCount = notifications.filter(n => !n.read).length

  const shellClass = [
    'admin-shell',
    collapsed ? 'sidebar-collapsed' : '',
    mobileOpen ? 'mobile-sidebar-open' : '',
  ].filter(Boolean).join(' ')

  // ---------------------------------------------------------------------------
  // Sidebar
  // ---------------------------------------------------------------------------
  const Sidebar = (
    <aside className="admin-sidebar">
      <Link href="/admin" className="admin-brand" aria-label="Boadel Operations home">
        <span className="admin-brand-logo">
          <Image src="/logo.png" alt="Boadel" width={96} height={32} priority unoptimized style={{ objectFit: 'contain', display: 'block' }} />
        </span>
        <span className="admin-brand-monogram">B</span>
      </Link>

      <div className="workspace-switch">
        <span className="workspace-avatar">B</span>
        <span><b>Boadel Wholesale</b><small>Business workspace</small></span>
        <ChevronDown size={14} />
      </div>

      <nav className="side-nav">
        {groups.map(group => (
          <div className="nav-group" key={group.label}>
            <span className="nav-label">{group.label}</span>
            {group.links.map(([label, href, Icon]) => {
              const isContent = selected.startsWith('content')
              const active =
                href === '/admin' ? isOverview
                : href.includes('?') ? (selected === 'automation/history' || selected === 'settings/users' || selected === 'settings/audit')
                : href === '/admin/content/calendar' ? selected === 'content/calendar'
                : href === '/admin/content' ? (isContent && selected !== 'content/calendar' && selected !== 'content/batches')
                : href === '/admin/automation' ? (isAutomation && !selected.includes('history'))
                : href === '/admin/settings' ? (selected.startsWith('settings') && !selected.includes('users') && !selected.includes('audit'))
                : selected === href.replace('/admin/', '')

              return (
                <Link
                  className={active ? 'side-link side-active' : 'side-link'}
                  href={href}
                  key={label}
                  onClick={() => setMobileOpen(false)}
                >
                  <Icon size={16} />
                  <span>{label}</span>
                  {label === 'Enquiries' && newEnquiryCount > 0 && (
                    <i>{newEnquiryCount > 99 ? '99+' : newEnquiryCount}</i>
                  )}
                </Link>
              )
            })}
          </div>
        ))}
      </nav>

      <div className="sidebar-bottom">
        <button onClick={() => toast('Help centre is not configured yet.')}>
          <CircleHelp size={16} />Help centre
        </button>
        <div className="user-profile" ref={userMenuRef} style={{ position: 'relative' }}>
          <button
            type="button"
            onClick={() => setShowUserMenu((v) => !v)}
            style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'none', border: 'none', cursor: 'pointer', width: '100%', padding: 0 }}
          >
            <div className="user-avatar" title={adminName}>{adminInitials}</div>
            <span>
              <b>{adminName}</b>
              <small style={{ textTransform: 'capitalize' }}>{adminRole}</small>
            </span>
            <MoreHorizontal size={18} style={{ marginLeft: 'auto', color: '#8994a2' }} />
          </button>

          {showUserMenu && (
            <div style={{
              position: 'absolute', bottom: '100%', left: 0, right: 0, marginBottom: 6,
              background: '#fff', border: '1px solid #e2e8f0', borderRadius: 8,
              boxShadow: '0 4px 16px rgba(0,0,0,0.10)', zIndex: 300, overflow: 'hidden',
            }}>
              <div style={{ padding: '10px 14px', borderBottom: '1px solid #f1f5f9' }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: '#1a2332' }}>{adminName}</div>
                <div style={{ fontSize: 10, color: '#8994a2', textTransform: 'capitalize' }}>{adminRole}</div>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                disabled={loggingOut}
                style={{
                  display: 'flex', alignItems: 'center', gap: 8,
                  width: '100%', padding: '10px 14px', border: 'none',
                  background: 'none', cursor: loggingOut ? 'not-allowed' : 'pointer',
                  fontSize: 11, color: '#ef4444', fontWeight: 600,
                  opacity: loggingOut ? 0.6 : 1,
                }}
              >
                <LogOut size={14} />
                {loggingOut ? 'Signing out…' : 'Sign out'}
              </button>
            </div>
          )}
        </div>
      </div>
    </aside>
  )

  // ---------------------------------------------------------------------------
  // Notifications panel
  // ---------------------------------------------------------------------------
  const NotificationsPanel = showNotifications && (
    <div
      style={{
        position: 'fixed', top: 48, right: 12, width: 320, zIndex: 200,
        background: '#fff', border: '1px solid #e2e8f0', borderRadius: 8,
        boxShadow: '0 8px 24px rgba(0,0,0,0.12)', overflow: 'hidden',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', borderBottom: '1px solid #e2e8f0' }}>
        <span style={{ fontSize: 11, fontWeight: 700, color: '#1a2332' }}>Notifications</span>
        {unreadCount > 0 && (
          <button
            onClick={() => setNotifications(prev => prev.map(n => ({ ...n, read: true })))}
            style={{ fontSize: 9, color: '#3b82f6', background: 'none', border: 'none', cursor: 'pointer', fontWeight: 600 }}
          >
            Mark all read
          </button>
        )}
      </div>
      <div style={{ maxHeight: 320, overflowY: 'auto' }}>
        {notifications.length === 0 ? (
          <div style={{ padding: '24px 14px', textAlign: 'center', color: '#8994a2', fontSize: 10 }}>
            You&apos;re all caught up.
          </div>
        ) : (
          notifications.map(n => (
            <div
              key={n.id}
              onClick={() => setNotifications(prev => prev.map(x => x.id === n.id ? { ...x, read: true } : x))}
              style={{
                padding: '10px 14px', borderBottom: '1px solid #f1f5f9', cursor: 'pointer',
                background: n.read ? '#fff' : '#f0f7ff',
                display: 'flex', flexDirection: 'column', gap: 2,
              }}
            >
              <span style={{ fontSize: 10, color: '#1a2332', fontWeight: n.read ? 400 : 600 }}>{n.message}</span>
              <span style={{ fontSize: 9, color: '#8994a2' }}>
                {n.timestamp.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  )

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------
  return (
    <div className={shellClass}>
      <RealtimeToast />

      {mobileOpen && (
        <div className="admin-mobile-backdrop" aria-hidden="true" onClick={() => setMobileOpen(false)} />
      )}

      {/* Click-outside to close notifications */}
      {showNotifications && (
        <div
          style={{ position: 'fixed', inset: 0, zIndex: 199 }}
          onClick={() => setShowNotifications(false)}
        />
      )}

      {NotificationsPanel}

      {Sidebar}

      <main className="admin-main">
        <header className="admin-topbar">
          <button
            className="icon-button"
            aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
            onClick={() => {
              if (window.innerWidth < 768) {
                setMobileOpen(!mobileOpen)
              } else {
                setCollapsed(!collapsed)
              }
            }}
          >
            {mobileOpen ? <X size={18} /> : <Menu size={18} />}
          </button>

          <div className="breadcrumbs">Boadel <span>/</span> {title[0]}</div>

          <div className="topbar-right">
            <span className="system-status"><i /> All systems operational</span>

            <button
              className="icon-button notification-button"
              aria-label="Notifications"
              style={{ position: 'relative' }}
              onClick={(e) => { e.stopPropagation(); setShowNotifications(v => !v) }}
            >
              <Bell size={17} />
              {unreadCount > 0 && (
                <i style={{
                  position: 'absolute', top: 2, right: 2,
                  width: 8, height: 8, borderRadius: '50%',
                  background: '#ef4444', border: '1px solid #fff',
                  display: 'block',
                }} />
              )}
            </button>

            <div className="top-avatar" title={adminName}>{adminInitials}</div>
          </div>
        </header>

        <div className="admin-content">
          <div className="admin-page-heading">
            <div>
              <div className="date-label">{liveDate}</div>
              <h1>{isOverview ? getGreeting(adminName) : title[0]}</h1>
              <p>{title[1]}</p>
            </div>
            <div className="heading-actions">
              {isOverview ? (
                <>
                  <button className="admin-button subtle" onClick={() => toast('Report prepared for export.')}>
                    <ArrowDownRight size={15} /> Export report
                  </button>
                  <Link className="admin-button primary" href="/admin/stock-intake">
                    <Plus size={15} /> Add stock
                  </Link>
                </>
              ) : isAutomation ? (
                <button
                  className={paused ? 'admin-button subtle' : 'admin-button danger'}
                  onClick={() => setPaused(!paused)}
                >
                  {paused ? <Play size={15} /> : <Pause size={15} />}
                  {paused ? 'Resume automations' : 'Emergency stop'}
                </button>
              ) : null}
            </div>
          </div>

          {isOverview ? (
            <>
              {/* ── Metric cards ── */}
              <div className="metric-grid">
                {metricsLoading ? (
                  Array.from({ length: 5 }).map((_, i) => <MetricSkeleton key={i} />)
                ) : (
                  <>
                    <Metric
                      label="Total units available"
                      value={summaryMetrics ? summaryMetrics.inventory.total_units.toLocaleString() : '—'}
                      detail={summaryMetrics ? `${summaryMetrics.inventory.total_skus} device SKUs` : '—'}
                    />
                    <Metric
                      label="New enquiries this week"
                      value={summaryMetrics ? summaryMetrics.enquiries.this_week.toString() : '—'}
                      detail={summaryMetrics ? `${summaryMetrics.enquiries.new_count} need qualification` : '—'}
                    />
                    <Metric
                      label="Pending quotations"
                      value={summaryMetrics ? summaryMetrics.quotations.pending.toString().padStart(2, '0') : '—'}
                      detail={summaryMetrics ? 'awaiting action' : '—'}
                    />
                    <Metric
                      label="Active orders"
                      value={summaryMetrics ? summaryMetrics.orders.active.toString().padStart(2, '0') : '—'}
                      detail={summaryMetrics ? `${summaryMetrics.orders.this_week} this week` : '—'}
                    />
                    <Metric
                      label="Published content"
                      value={summaryMetrics ? summaryMetrics.content.published.toString() : '—'}
                      detail={summaryMetrics ? `${summaryMetrics.content.scheduled} scheduled` : '—'}
                    />
                  </>
                )}
              </div>

              <div className="dashboard-grid">
                {/* ── Automation health ── */}
                <section className="panel automation-panel" style={{ gridColumn: '1 / -1' }}>
                  <div className="panel-heading">
                    <div><h2>Automation health</h2><p>Workflow activity today</p></div>
                    <Link href="/admin/automation" className="icon-button"><ArrowRight size={16} /></Link>
                  </div>

                  {workflowsLoading ? (
                    <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 12 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                        <Skeleton w={56} h={56} radius={28} />
                        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
                          <Skeleton w="30%" h={28} radius={6} />
                          <Skeleton w="20%" h={11} />
                        </div>
                      </div>
                      {[1, 2, 3].map(i => (
                        <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 0', borderBottom: '1px solid #f1f5f9' }}>
                          <Skeleton w="25%" h={11} />
                          <Skeleton w={28} h={11} />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <>
                      <div className="health-score">
                        <div>
                          <strong>
                            {liveWorkflows.length > 0
                              ? `${Math.round((liveWorkflows.filter(w => w.last_run_status === 'success' || w.last_run_status === 'Completed').length / liveWorkflows.length) * 100)}`
                              : '—'}
                            <span>%</span>
                          </strong>
                          <small>successful runs</small>
                        </div>
                        <div className="health-gauge"><Gauge size={33} strokeWidth={1.4} /></div>
                      </div>
                      <div className="health-rows">
                        {liveWorkflows.length > 0 ? (
                          <>
                            <div>
                              <span><i className="status-dot green" />Completed</span>
                              <b>{liveWorkflows.filter(w => w.last_run_status === 'success' || w.last_run_status === 'Completed').length.toString().padStart(2, '0')}</b>
                            </div>
                            <div>
                              <span><i className="status-dot blue" />Running</span>
                              <b>{liveWorkflows.filter(w => w.status === 'Running' || w.status === 'running').length.toString().padStart(2, '0')}</b>
                            </div>
                            <div>
                              <span><i className="status-dot orange" />Needs attention</span>
                              <b>{liveWorkflows.filter(w => w.last_run_status === 'Failed' || w.last_run_status === 'error').length.toString().padStart(2, '0')}</b>
                            </div>
                          </>
                        ) : (
                          <div style={{ color: '#8994a2', fontSize: 11, padding: '8px 0' }}>
                            No recent workflow runs.
                          </div>
                        )}
                      </div>
                    </>
                  )}
                  <Link className="panel-footer-link" href="/admin/automation">View all workflows <ArrowRight size={14} /></Link>
                </section>

                {/* ── Recent notifications ── */}
                <section className="panel enquiries-panel">
                  <div className="panel-heading">
                    <div><h2>Recent notifications</h2><p>Live activity across the workspace</p></div>
                    <Link href="/admin/enquiries" className="panel-view">All enquiries <ArrowRight size={14} /></Link>
                  </div>
                  <div style={{ padding: '12px 16px 6px' }}>
                    {notificationsLoading ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
                        {Array.from({ length: 4 }).map((_, i) => (
                          <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, padding: '12px 0', borderBottom: '1px solid #f1f5f9' }}>
                            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 5 }}>
                              <Skeleton w="80%" h={11} />
                              <Skeleton w="30%" h={9} />
                            </div>
                            <Skeleton w={36} h={9} style={{ flexShrink: 0 }} />
                          </div>
                        ))}
                      </div>
                    ) : notifications.length === 0 ? (
                      <div style={{ padding: '20px 0', textAlign: 'center', color: '#8994a2', fontSize: 11 }}>
                        No notifications yet. Activity will appear here in real time.
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
                        {notifications.slice(0, 6).map(n => (
                          <div key={n.id} style={{
                            display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start',
                            gap: 12, padding: '10px 0', borderBottom: '1px solid #f1f5f9',
                          }}>
                            <span style={{ fontSize: 11, color: '#1a2332', fontWeight: n.read ? 400 : 600, flex: 1 }}>{n.message}</span>
                            <span style={{ fontSize: 10, color: '#8994a2', whiteSpace: 'nowrap', flexShrink: 0 }}>
                              {n.timestamp.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </section>

                {/* Quick links */}
                <section className="panel activity-panel">
                  <div className="panel-heading">
                    <div><h2>Quick actions</h2><p>Jump to common tasks</p></div>
                  </div>
                  <div className="activity-list">
                    {[
                      { icon: <Boxes size={15} />, label: 'Add new stock batch', href: '/admin/stock-intake', type: 'stock' },
                      { icon: <Users size={15} />, label: 'View new enquiries', href: '/admin/enquiries', type: 'enquiry' },
                      { icon: <FileText size={15} />, label: 'Review quotations', href: '/admin/quotations', type: 'content' },
                      { icon: <ShoppingBag size={15} />, label: 'Check orders', href: '/admin/orders', type: 'order' },
                    ].map(item => (
                      <Link href={item.href} key={item.label} className="activity-item" style={{ textDecoration: 'none' }}>
                        <span className={`activity-icon ${item.type}`}>{item.icon}</span>
                        <div><b>{item.label}</b></div>
                        <ArrowRight size={13} style={{ color: '#8994a2', flexShrink: 0 }} />
                      </Link>
                    ))}
                  </div>
                  <Link className="panel-footer-link" href="/admin/automation?view=history">
                    View workflow history <ArrowRight size={14} />
                  </Link>
                </section>
              </div>
            </>
          ) : (
            children
          )}

          <footer className="admin-footer">
            <span>Boadel operations <span>·</span> Admin workspace</span>
            <span>v0.1.0 <span>·</span> <button onClick={() => toast('System status: operational.')}>System status <i /></button></span>
          </footer>
        </div>
      </main>
    </div>
  )
}
