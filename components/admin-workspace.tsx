'use client'

import React, { useState, useEffect } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { toast } from 'sonner'
import { Activity, ArrowDownRight, ArrowRight, ArrowUpRight, BarChart3, Bell, Boxes, Check, ChevronDown, CircleHelp, Clock3, FileText, Gauge, LayoutDashboard, Menu, MoreHorizontal, Pause, Play, Plus, Search, Settings, ShieldAlert, ShoppingBag, Sparkles, Users, X } from 'lucide-react'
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
interface InventoryRow {
  id: string; model: string; storage_capacity: string; grade: string
  batch_id: string | null; quantity_available: number; quantity_reserved: number; status: string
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

const inventory = [
  ['Galaxy S24 Ultra', '256 GB', 'A', 'B-24119', '148', '12', 'Active'],
  ['Galaxy S23 Ultra', '256 GB', 'A', 'B-24115', '92', '8', 'Active'],
  ['Galaxy S23', '128 GB', 'B', 'B-24112', '214', '24', 'Active'],
  ['Galaxy A54 5G', '128 GB', 'A', 'B-24108', '176', '0', 'Active'],
  ['Galaxy A34 5G', '128 GB', 'B', 'B-24104', '305', '16', 'Active'],
  ['Galaxy Z Flip5', '256 GB', 'A', 'B-24098', '38', '0', 'Low stock'],
]
const workflows = [
  ['New enquiry qualification', 'Sales · On form submission', 'Running', 'Just now', '12 sec'],
  ['Stock availability sync', 'Inventory · On stock update', 'Completed', '2 min ago', '4 sec'],
  ['Article quality pipeline', 'Content · Scheduled batch', 'Running', '8 min ago', '2m 14s'],
  ['Buyer follow-up reminder', 'CRM · Daily at 09:00', 'Queued', 'Today, 09:00', '—'],
  ['Quotation expiry check', 'Sales · Daily at 08:30', 'Completed', 'Today, 08:30', '9 sec'],
]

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
  const [activeTab, setActiveTab] = useState('All stock')
  const [query, setQuery] = useState('')

  // Live dashboard data
  const [summaryMetrics, setSummaryMetrics] = useState<SummaryMetrics | null>(null)
  const [liveInventory, setLiveInventory] = useState<InventoryRow[]>([])
  const [liveWorkflows, setLiveWorkflows] = useState<WorkflowRow[]>([])
  const [dataLoading, setDataLoading] = useState(false)

  const normalized = section || 'overview'
  const selected = normalized === '' ? 'overview' : normalized
  const title = titles[selected] || titles[selected.split('/')[0]] || ['Workspace', 'Business operations and configuration.']
  const isOverview = selected === 'overview'
  const isInventory = selected === 'inventory'
  const isContent = selected.startsWith('content')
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
      fetch('/api/inventory?limit=6').then(r => r.ok ? r.json() : []),
      fetch('/api/automation/workflows').then(r => r.ok ? r.json() : { workflows: [] }),
    ]).then(([summary, inv, wf]) => {
      if (summary) setSummaryMetrics(summary)
      if (Array.isArray(inv)) setLiveInventory(inv.slice(0, 6))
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
              ) : isInventory ? (
                <>
                  <button className="admin-button subtle" onClick={() => flash('CSV export prepared.')}><ArrowDownRight size={15} /> Export</button>
                  <button className="admin-button primary" onClick={() => flash('New stock batch is ready to configure.')}><Plus size={15} /> Add inventory</button>
                </>
              ) : isAutomation ? (
                <button className={paused ? 'admin-button subtle' : 'admin-button danger'} onClick={() => setPaused(!paused)}>
                  {paused ? <Play size={15} /> : <Pause size={15} />}{paused ? 'Resume automations' : 'Emergency stop'}
                </button>
              ) : (
                <button className="admin-button primary" onClick={() => flash('New item is ready to configure.')}><Plus size={15} /> Create new</button>
              )}
            </div>
          </div>

          {isOverview ? (
            <>
              {dataLoading && <span className="loading-hint">Refreshing…</span>}
              <div className="metric-grid">
                <Metric
                  label="Available inventory"
                  value={summaryMetrics ? summaryMetrics.inventory.total_units.toString() : '973'}
                  change="8.4%"
                  detail={summaryMetrics ? `${summaryMetrics.inventory.total_skus} models in stock` : 'units across 6 models'}
                />
                <Metric
                  label="New enquiries"
                  value={summaryMetrics ? summaryMetrics.enquiries.this_week.toString() : '18'}
                  change="12.5%"
                  detail={summaryMetrics ? `${summaryMetrics.enquiries.new_count} need qualification` : '4 need qualification'}
                />
                <Metric
                  label="Pending quotations"
                  value={summaryMetrics ? summaryMetrics.quotations.pending.toString().padStart(2, '0') : '07'}
                  detail={summaryMetrics ? 'awaiting action' : '$ — pricing not configured'}
                />
                <Metric
                  label="Active orders"
                  value={summaryMetrics ? summaryMetrics.orders.active.toString().padStart(2, '0') : '12'}
                  change={summaryMetrics ? `${summaryMetrics.orders.this_week} this week` : '2 this week'}
                  detail={summaryMetrics ? `${summaryMetrics.orders.this_week} this week` : '3 awaiting fulfilment'}
                />
                <Metric
                  label="Published content"
                  value={summaryMetrics ? summaryMetrics.content.published.toString() : '24'}
                  change="3 this week"
                  detail={summaryMetrics ? `${summaryMetrics.content.scheduled} scheduled` : '4 scheduled next'}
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
                  <div className="health-score"><div><strong>98.6<span>%</span></strong><small>successful runs</small></div><div className="health-gauge"><Gauge size={33} strokeWidth={1.4} /></div></div>
                  <div className="health-rows"><div><span><i className="status-dot green" />Completed</span><b>142</b></div><div><span><i className="status-dot blue" />Running</span><b>03</b></div><div><span><i className="status-dot orange" />Needs attention</span><b>02</b></div></div>
                  <Link className="panel-footer-link" href="/admin/automation">View all workflows <ArrowRight size={14} /></Link>
                </section>
                <section className="panel enquiries-panel">
                  <div className="panel-heading"><div><h2>Latest enquiries</h2><p>Recent buyer requests</p></div><Link href="/admin/enquiries" className="panel-view">View all <ArrowRight size={14} /></Link></div>
                  <div className="compact-table"><div className="compact-row table-head"><span>BUYER</span><span>REQUIREMENT</span><span>STATUS</span><span>RECEIVED</span></div>{[['Harbour Mobile Ltd.','100 × Galaxy S24 Ultra','Qualified','12 min ago'],['Device House Group','Mixed S & A series · 250 units','New','48 min ago'],['Metro Telecom','40 × Galaxy Z Flip5','In review','2 hours ago'],['Reboot Retail','80 × Galaxy S23 · Grade A','Qualified','3 hours ago']].map(row=><div className="compact-row" key={row[0]}><span className="buyer-cell"><i>{row[0].split(' ').map((w: string)=>w[0]).slice(0,2).join('')}</i>{row[0]}</span><span>{row[1]}</span><span><em className={`status-pill ${row[2].toLowerCase().replace(' ','-')}`}>{row[2]}</em></span><span>{row[3]}</span></div>)}</div>
                </section>
                <section className="panel activity-panel">
                  <div className="panel-heading"><div><h2>Recent activity</h2><p>Across your workspace</p></div><button className="icon-button" onClick={() => flash('Activity feed refreshed.')}><MoreHorizontal size={17} /></button></div>
                  <div className="activity-list">{[['stock','Stock batch updated','Galaxy S23 · Batch B-24112','10 min ago'],['enquiry','New enquiry received','Harbour Mobile Ltd.','12 min ago'],['content','Article published','Samsung device grading guide','1 hour ago'],['order','Order status changed','Order #NS-1048 · Dispatched','2 hours ago']].map(item=><div className="activity-item" key={item[1]}><span className={`activity-icon ${item[0]}`}>{item[0]==='stock'?<Boxes size={15}/>:item[0]==='enquiry'?<Users size={15}/>:item[0]==='content'?<FileText size={15}/>:<ShoppingBag size={15}/>}</span><div><b>{item[1]}</b><small>{item[2]}</small></div><time>{item[3]}</time></div>)}</div>
                  <Link className="panel-footer-link" href="/admin/automation?view=history">View activity history <ArrowRight size={14} /></Link>
                </section>
              </div>
            </>
          ) : isInventory ? (
            <section className="panel inventory-panel">
              <div className="inventory-toolbar"><div className="tab-row">{['All stock','Active','Low stock','Archived'].map(t=><button key={t} onClick={()=>setActiveTab(t)} className={activeTab===t?'inventory-tab selected':'inventory-tab'}>{t}{t==='Low stock'&&<i>1</i>}</button>)}</div><div className="inventory-tools"><label><Search size={15}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search inventory" /></label><button onClick={()=>flash('Filters opened.')} className="admin-button subtle">Filters <ChevronDown size={14}/></button></div></div>
              <div className="data-table"><div className="data-row data-head"><span><input type="checkbox" aria-label="Select all inventory" /></span><span>DEVICE</span><span>GRADE</span><span>BATCH REF.</span><span>AVAILABLE</span><span>RESERVED</span><span>STATUS</span><span /></div>{(liveInventory.length > 0 ? liveInventory.map(r => [r.model, r.storage_capacity, r.grade, r.batch_id ?? '—', r.quantity_available.toString(), r.quantity_reserved.toString(), r.status] as string[]) : inventory).filter(r=>r[0].toLowerCase().includes(query.toLowerCase())&&(activeTab==='All stock'||activeTab==='Active'||activeTab==='Low stock'&&r[6]==='Low stock')).map(r=><div className="data-row" key={r[0]}><span><input type="checkbox" aria-label={`Select ${r[0]}`} /></span><span className="device-name"><b>{r[0]}</b><small>{r[1]} · Updated today</small></span><span><i className="grade-badge">{r[2]}</i></span><span className="mono">{r[3]}</span><span><b>{r[4]}</b> units</span><span>{r[5]}</span><span><em className={r[6]==='Low stock'?'stock-status low':'stock-status'}><i />{r[6]}</em></span><button className="icon-button" aria-label={`More options for ${r[0]}`} onClick={()=>flash(`Actions for ${r[0]}`)}><MoreHorizontal size={17}/></button></div>)}</div>
              <div className="table-foot"><span>Showing 6 of 24 inventory batches</span><div><button disabled>Previous</button><button>Next <ArrowRight size={13}/></button></div></div>
            </section>
          ) : isAutomation ? (
            <>
              <div className="automation-summary"><div><span>WORKFLOWS</span><b>18</b><small>Across all operations</small></div><div><span>RUNNING NOW</span><b>03</b><small>2 scheduled · 1 triggered</small></div><div><span>SUCCESS RATE</span><b>98.6%</b><small>Over the last 30 days</small></div><div><span>NEEDS ATTENTION</span><b className="attention-count">02</b><small>Review failed executions</small></div></div>
              <section className="panel workflow-panel"><div className="workflow-heading"><div><h2>Workflow registry</h2><p>Automations across your business operations</p></div><div className="workflow-filters"><button className="admin-button subtle" onClick={()=>flash('Workflow filters opened.')}>All categories <ChevronDown size={14}/></button><button className="admin-button subtle" onClick={()=>flash('Workflow search ready.')}><Search size={15}/> Search</button></div></div><div className="workflow-table"><div className="workflow-row workflow-head"><span>WORKFLOW</span><span>TRIGGER</span><span>STATUS</span><span>LAST RUN</span><span>DURATION</span><span /></div>{(liveWorkflows.length > 0 ? liveWorkflows.map(w => [w.name, `${w.category} · ${w.cron_expression ?? 'Event-driven'}`, w.last_run_status ?? w.status, w.last_run_at ? new Date(w.last_run_at).toLocaleString() : '—', w.last_run_duration_ms ? `${w.last_run_duration_ms}ms` : '—'] as string[]) : workflows).map(w=><div className="workflow-row" key={w[0]}><span><b>{w[0]}</b><small>{w[1].split(' · ')[0]}</small></span><span>{w[1].split(' · ')[1]}</span><span><em className={`workflow-status ${w[2].toLowerCase()}`}><i />{w[2]}</em></span><span>{w[3]}</span><span>{w[4]}</span><button className="icon-button" aria-label={`Manage ${w[0]}`} onClick={()=>flash(`Workflow details: ${w[0]}`)}><MoreHorizontal size={17}/></button></div>)}</div><div className="workflow-foot">Showing 5 of 18 workflows <Link href="/admin/automation?view=history">View execution history <ArrowRight size={14}/></Link></div></section>
              <section className="safety-note"><ShieldAlert size={18}/><div><b>Automations are in demonstration mode</b><p>Workflow states and run history shown here are illustrative. Connect and configure your job runner to execute business workflows.</p></div></section>
            </>
          ) : isContent ? (
            <>
              <div className="content-stats"><div><span>IN PRODUCTION</span><b>03</b><small>Articles processing</small></div><div><span>AWAITING SCHEDULE</span><b>08</b><small>Passed quality checks</small></div><div><span>PUBLISHED THIS MONTH</span><b>12</b><small>Across 4 topic clusters</small></div><div><span>QUALITY PASS RATE</span><b>94.2%</b><small>After automatic corrections</small></div></div>
              <section className="panel pipeline-panel"><div className="workflow-heading"><div><h2>Publishing pipeline</h2><p>Autonomous research through publication</p></div><button className="admin-button primary" onClick={()=>flash('New content batch is ready to configure.')}><Plus size={15}/> Create batch</button></div><div className="pipeline">{[['01','Research','Topics & clusters'],['02','Generate','Draft content'],['03','Quality review','8 checks'],['04','Schedule','Calendar'],['05','Publish','Automatic']].map((s,i)=><div className="pipeline-stage" key={s[0]}><div className={i<2?'stage-number complete':i===2?'stage-number processing':'stage-number'}>{i<2?<Check size={15}/>:s[0]}</div><b>{s[1]}</b><small>{s[2]}</small>{i<4&&<span className="pipeline-connector"/>}</div>)}</div></section>
              <section className="panel workflow-panel"><div className="workflow-heading"><div><h2>Recent content</h2><p>Quality-checked and search-ready articles</p></div><Link href="/admin/content/calendar" className="panel-view">View calendar <ArrowRight size={14}/></Link></div><div className="workflow-table"><div className="content-row content-head"><span>ARTICLE</span><span>TOPIC CLUSTER</span><span>QUALITY</span><span>STATUS</span><span>UPDATED</span></div>{[['How to assess pre-owned Samsung stock for your business','Wholesale guides','8 / 8 checks','Published','14 Nov'],['Samsung device grading: what buyers should know','Device condition','8 / 8 checks','Scheduled','Tomorrow'],['Galaxy S series resale trends for 2026','Market insights','7 / 8 checks','In review','Today']].map(a=><div className="content-row" key={a[0]}><span><b>{a[0]}</b></span><span>{a[1]}</span><span>{a[2]}</span><span><em className={`status-pill ${a[3].toLowerCase().replace(' ','-')}`}>{a[3]}</em></span><span>{a[4]}</span></div>)}</div></section>
            </>
          ) : (
            <div className="section-placeholder">
              <div className="placeholder-icon"><Sparkles size={21}/></div>
              <span className="eyebrow">WORKSPACE MODULE</span>
              <h2>{title[0]}</h2>
              <p>{title[1]} This module is ready for connection to your configured business services.</p>
              <button className="admin-button subtle" onClick={()=>flash('Module configuration saved.')}>Configure module <ArrowRight size={15}/></button>
              <div className="placeholder-rule"/>
              <div className="placeholder-fields"><span>SETUP STATUS</span><b><i/>Configuration needed</b><span>CONNECTED SERVICE</span><b>Not connected</b><span>BUSINESS RULES</span><b>Ready to define</b></div>
            </div>
          )}

          {children}

          <footer className="admin-footer">
            <span>Boadel operations <span>·</span> Demonstration workspace</span>
            <span>v0.1.0 <span>·</span> <button onClick={()=>flash('System status: operational.')}>System status <i /></button></span>
          </footer>
        </div>
      </main>

    </div>
  )
}
