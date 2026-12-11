'use client'

import React, { useState, useEffect } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { toast } from 'sonner'
import { Activity, ArrowDownRight, ArrowRight, ArrowUpRight, BarChart3, Bell, Boxes, ChevronDown, CircleHelp, Clock3, FileText, Gauge, LayoutDashboard, Menu, MoreHorizontal, Pause, Play, Plus, Search, Settings, ShieldAlert, ShoppingBag, Users, X } from 'lucide-react'
import RealtimeToast from '@/components/admin/RealtimeToast'

// ---------------------------------------------------------------------------
// Types for live dashboard data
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

const groups = [
  { label: 'OVERVIEW', links: [['Dashboard', '/admin', LayoutDashboard]] },
  { label: 'BUSINESS', links: [['Inventory', '/admin/inventory', Boxes], ['Stock intake', '/admin/stock-intake', ArrowDownRight], ['Buyers', '/admin/buyers', Users], ['Enquiries', '/admin/enquiries', Bell], ['Quotations', '/admin/quotations', FileText], ['Orders', '/admin/orders', ShoppingBag], ['Payments', '/admin/payments', Activity], ['Fulfilment', '/admin/fulfilment', ArrowRight]] },
  { label: 'MARKETING', links: [['Content studio', '/admin/content', FileText], ['Content calendar', '/admin/content/calendar', Clock3], ['SEO & AEO', '/admin/seo', Search], ['Analytics', '/admin/analytics', BarChart3]] },
  { label: 'AUTOMATION', links: [['Automation centre', '/admin/automation', Gauge], ['MCP integrations', '/admin/mcp', Activity], ['Workflow history', '/admin/automation?view=history', Clock3]] },
  { label: 'ADMINISTRATION', links: [['Settings', '/admin/settings', Settings], ['Users & permissions', '/admin/settings?tab=users', Users], ['Audit logs', '/admin/settings?tab=audit', ShieldAlert]] },
] as const

const titles: Record<string, [string, string]> = {
  overview: ['Good morning.', 'Here\u2019s the business at a glance.'], inventory: ['Inventory', 'Manage live stock by model, grade and intake batch.'], 'stock-intake': ['Stock intake', 'Receive new batches and reconcile available quantities.'], buyers: ['Buyers', 'Business accounts, purchase history and relationship status.'], enquiries: ['Enquiries', 'Incoming wholesale requests and qualification status.'], quotations: ['Quotations', 'Pricing requests, quote versions and follow-up status.'], orders: ['Orders', 'Track confirmed orders and stock allocation.'], payments: ['Payments', 'Verified payments and outstanding balances.'], fulfilment: ['Fulfilment', 'Dispatch progress and delivery coordination.'], content: ['Content studio', 'Autonomous content production, review and publishing.'], 'content/batches': ['Content batches', 'Configure and monitor bulk article generation.'], 'content/calendar': ['Content calendar', 'Scheduled publication and editorial activity.'], seo: ['SEO & AEO', 'Search health, topic coverage and content opportunities.'], analytics: ['Analytics', 'Commercial performance across the acquisition journey.'], automation: ['Automation centre', 'Monitor and control the workflows that run the business.'], mcp: ['MCP integrations', 'Approved tools, clients and secure access.'], settings: ['Settings', 'Business rules and platform configuration.'], 'settings/users': ['Users & permissions', 'Staff access and role configuration.'], 'settings/audit': ['Audit logs', 'A record of consequential business and system actions.'], 'automation/history': ['Workflow history', 'Recent workflow executions and outcomes.'],
}

function Metric({ label, value, change, detail }: { label: string; value: string; change?: string; detail: string }) {
  return <div className="metric"><span>{label}</span><strong>{value}</strong><div>{change && <b><ArrowUpRight size={13} />{change}</b>}<small>{detail}</small></div></div>
}

export default function AdminWorkspace({ section, children }: { section: string; children?: React.ReactNode }) {
  const [collapsed, setCollapsed] = useState(false)
  // Mobile: sidebar is an overlay, hidden by default
  const [mobileOpen, setMobileOpen] = useState(false)
  const [paused, setPaused] = useState(false)

  // Live dashboard data
  const [summaryMetrics, setSummaryMetrics] = useState<SummaryMetrics | null>(null)
  const [liveWorkflows, setLiveWorkflows] = useState<WorkflowRow[]>([])
  const [dataLoading, setDataLoading] = useState(false)

  const normalized = section || 'overview'
  const selected = normalized === '' ? 'overview' : normalized
  const title = titles[selected] || titles[selected.split('/')[0]] || ['Workspace', 'Business operations and configuration.']
  const isOverview = selected === 'overview'
  const isAutomation = selected.startsWith('automation')
  const flash = (message: string) => toast(message)

  // Close mobile sidebar when window widens past mobile breakpoint
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)')
    const handler = (e: MediaQueryListEvent) => { if (e.matches) setMobileOpen(false) }
    mq.addEventListener('change', handler)
    return () => mq.removeEventListener('change', handler)
  }, [])

  // Prevent body scroll while mobile sidebar is open
  useEffect(() => {
    document.body.style.overflow = mobileOpen ? 'hidden' : ''
    return () => { document.body.style.overflow = '' }
  }, [mobileOpen])

  // Fetch live overview data once when the overview section is active
  useEffect(() => {
    if (!isOverview) return
    setDataLoading(true)
    Promise.all([
      fetch('/api/analytics?summary=true').then(r => r.ok ? r.json() : null),
      fetch('/api/automation/workflows').then(r => r.ok ? r.json() : { workflows: [] }),
    ]).then(([summary, wf]) => {
      if (summary) setSummaryMetrics(summary)
      if (wf?.workflows) setLiveWorkflows(wf.workflows.slice(0, 5))
    }).catch(console.error).finally(() => setDataLoading(false))
  }, [isOverview])

  const shellClass = [
    'admin-shell',
    collapsed ? 'sidebar-collapsed' : '',
    mobileOpen ? 'mobile-sidebar-open' : '',
  ].filter(Boolean).join(' ')

  const Sidebar = (
    <aside className="admin-sidebar">
      {/* Brand — logo image on wide sidebar, monogram when collapsed */}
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
              const active = href === '/admin' ? isOverview : href.includes('?') ? selected === 'automation/history' || selected === 'settings/users' : href === '/admin/content/calendar' ? selected === 'content/calendar' : href === '/admin/content' ? isContent && selected !== 'content/calendar' && selected !== 'content/batches' : href === '/admin/automation' ? isAutomation : href === '/admin/settings' ? selected.startsWith('settings') : selected === href.replace('/admin/', '')
              return (
                <Link
                  className={active ? 'side-link side-active' : 'side-link'}
                  href={href}
                  key={label}
                  onClick={() => setMobileOpen(false)}
                >
                  <Icon size={16} /><span>{label}</span>{label === 'Enquiries' && <i>4</i>}
                </Link>
              )
            })}
          </div>
        ))}
      </nav>

      <div className="sidebar-bottom">
        <button onClick={() => flash('Help centre is not configured yet.')}><CircleHelp size={16} />Help centre</button>
        <div className="user-profile">
          <div className="user-avatar">JD</div>
          <span><b>Workspace admin</b><small>Administrator</small></span>
          <MoreHorizontal size={18} />
        </div>
      </div>
    </aside>
  )

  return (
    <div className={shellClass}>
      {/* Realtime toast notifications — rendered unconditionally for all admin pages */}
      <RealtimeToast />

      {/* Mobile backdrop */}
      {mobileOpen && (
        <div
          className="admin-mobile-backdrop"
          aria-hidden="true"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {Sidebar}

      <main className="admin-main">
        <header className="admin-topbar">
          {/* Desktop: collapse sidebar. Mobile: open overlay sidebar */}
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
            <button className="icon-button notification-button" aria-label="Notifications" onClick={() => flash('You\u2019re all caught up.')}><Bell size={17} /><i /></button>
            <div className="top-avatar">JD</div>
          </div>
        </header>

        <div className="admin-content">
          <div className="admin-page-heading">
            <div>
              <div className="date-label">TUESDAY, 25 NOVEMBER 2026</div>
              <h1>{title[0]}</h1>
              <p>{title[1]}</p>
            </div>
            <div className="heading-actions">
              {isOverview ? (
                <>
                  <button className="admin-button subtle" onClick={() => flash('Report prepared for export.')}><ArrowDownRight size={15} /> Export report</button>
                  <Link className="admin-button primary" href="/admin/stock-intake"><Plus size={15} /> Add stock</Link>
                </>
              ) : isAutomation ? (
                <button className={paused ? 'admin-button subtle' : 'admin-button danger'} onClick={() => setPaused(!paused)}>
                  {paused ? <Play size={15} /> : <Pause size={15} />}{paused ? 'Resume automations' : 'Emergency stop'}
                </button>
              ) : null}
            </div>
          </div>

          {isOverview ? (
            <>
              {dataLoading && <span className="loading-hint">Refreshing…</span>}
              <div className="metric-grid">
                <Metric
                  label="Available inventory"
                  value={summaryMetrics ? summaryMetrics.inventory.total_units.toString() : '—'}
                  change={summaryMetrics ? '8.4%' : undefined}
                  detail={summaryMetrics ? `${summaryMetrics.inventory.total_skus} models in stock` : 'Loading…'}
                />
                <Metric
                  label="New enquiries"
                  value={summaryMetrics ? summaryMetrics.enquiries.this_week.toString() : '—'}
                  change={summaryMetrics ? '12.5%' : undefined}
                  detail={summaryMetrics ? `${summaryMetrics.enquiries.new_count} need qualification` : 'Loading…'}
                />
                <Metric
                  label="Pending quotations"
                  value={summaryMetrics ? summaryMetrics.quotations.pending.toString().padStart(2, '0') : '—'}
                  detail={summaryMetrics ? 'awaiting action' : 'Loading…'}
                />
                <Metric
                  label="Active orders"
                  value={summaryMetrics ? summaryMetrics.orders.active.toString().padStart(2, '0') : '—'}
                  change={summaryMetrics ? `${summaryMetrics.orders.this_week} this week` : undefined}
                  detail={summaryMetrics ? `${summaryMetrics.orders.this_week} this week` : 'Loading…'}
                />
                <Metric
                  label="Published content"
                  value={summaryMetrics ? summaryMetrics.content.published.toString() : '—'}
                  change={summaryMetrics ? '3 this week' : undefined}
                  detail={summaryMetrics ? `${summaryMetrics.content.scheduled} scheduled` : 'Loading…'}
                />
              </div>
              <div className="dashboard-grid">
                <section className="panel performance-panel">
                  <div className="panel-heading"><div><h2>Enquiry activity</h2><p>Qualified wholesale enquiries</p></div><button className="period-select" onClick={() => flash('Showing the last 7 days.')}>Last 7 days <ChevronDown size={14} /></button></div>
                  <div className="chart-legend"><span><i className="legend-primary" /> Enquiries</span><span><i className="legend-secondary" /> Qualified</span></div>
                  <div className="chart-area"><div className="chart-y"><span>24</span><span>18</span><span>12</span><span>6</span><span>0</span></div><div className="chart-lines"><i /><i /><i /><i /><i /><div className="chart-bars">{[[35,17],[51,23],[42,20],[68,32],[54,26],[84,40],[62,29]].map((v,i)=><div className="bar-pair" key={i}><span style={{height:`${v[0]}%`}} /><span style={{height:`${v[1]}%`}} /></div>)}</div><div className="chart-x"><span>19 Nov</span><span>20 Nov</span><span>21 Nov</span><span>22 Nov</span><span>23 Nov</span><span>24 Nov</span><span>25 Nov</span></div></div></div>
                </section>
                <section className="panel automation-panel">
                  <div className="panel-heading"><div><h2>Automation health</h2><p>Workflow activity today</p></div><Link href="/admin/automation" className="icon-button"><ArrowRight size={16} /></Link></div>
                  <div className="health-score"><div><strong>{liveWorkflows.length > 0 ? '—' : '—'}<span>%</span></strong><small>successful runs</small></div><div className="health-gauge"><Gauge size={33} strokeWidth={1.4} /></div></div>
                  <div className="health-rows">
                    {liveWorkflows.length > 0 ? (
                      <>
                        <div><span><i className="status-dot green" />Completed</span><b>{liveWorkflows.filter(w => w.last_run_status === 'success').length.toString().padStart(2,'0')}</b></div>
                        <div><span><i className="status-dot blue" />Running</span><b>{liveWorkflows.filter(w => w.status === 'running').length.toString().padStart(2,'0')}</b></div>
                        <div><span><i className="status-dot orange" />Needs attention</span><b>{liveWorkflows.filter(w => w.last_run_status === 'error').length.toString().padStart(2,'0')}</b></div>
                      </>
                    ) : (
                      <div style={{ color: '#8994a2', fontSize: 9, padding: '8px 0' }}>Loading workflow data…</div>
                    )}
                  </div>
                  <Link className="panel-footer-link" href="/admin/automation">View all workflows <ArrowRight size={14} /></Link>
                </section>
                <section className="panel enquiries-panel">
                  <div className="panel-heading"><div><h2>Latest enquiries</h2><p>Recent buyer requests</p></div><Link href="/admin/enquiries" className="panel-view">View all <ArrowRight size={14} /></Link></div>
                  <div className="compact-table">
                    <div className="compact-row table-head"><span>BUYER</span><span>REQUIREMENT</span><span>STATUS</span><span>RECEIVED</span></div>
                    {dataLoading ? (
                      <div style={{ padding: '16px', textAlign: 'center', color: '#8994a2', fontSize: 9 }}>Loading enquiries…</div>
                    ) : (
                      <div style={{ padding: '16px', textAlign: 'center', color: '#8994a2', fontSize: 9 }}>
                        Visit <Link href="/admin/enquiries" style={{ color: '#3b82f6' }}>Enquiries</Link> to see all recent requests.
                      </div>
                    )}
                  </div>
                </section>
                <section className="panel activity-panel">
                  <div className="panel-heading"><div><h2>Recent activity</h2><p>Across your workspace</p></div><button className="icon-button" onClick={() => flash('Activity feed refreshed.')}><MoreHorizontal size={17} /></button></div>
                  <div className="activity-list">
                    {dataLoading ? (
                      <div style={{ padding: '16px', textAlign: 'center', color: '#8994a2', fontSize: 9 }}>Loading activity…</div>
                    ) : (
                      <div style={{ padding: '16px', textAlign: 'center', color: '#8994a2', fontSize: 9 }}>No recent activity.</div>
                    )}
                  </div>
                  <Link className="panel-footer-link" href="/admin/automation?view=history">View activity history <ArrowRight size={14} /></Link>
                </section>
              </div>
            </>
          ) : (
            /* All other sections render their own page component via children */
            children
          )}

          <footer className="admin-footer">
            <span>Boadel operations <span>·</span> Demonstration workspace</span>
            <span>v0.1.0 <span>·</span> <button onClick={()=>flash('System status: operational.')}>System status <i /></button></span>
          </footer>
        </div>
      </main>

    </div>
  )
}
