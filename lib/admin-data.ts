/**
 * Admin data fetch helpers.
 *
 * Typed wrappers around the Next.js Route Handler endpoints used by Admin
 * Server Components. Each helper:
 *   - Calls `fetch` with absolute URLs constructed from NEXT_PUBLIC_APP_URL
 *     (falls back to http://localhost:3000 for local development).
 *   - Forwards the Cookie header so the service-role session is preserved.
 *   - Throws a descriptive error on non-2xx responses so callers can handle
 *     them (e.g. render an error boundary or return a fallback).
 *
 * These helpers are intentionally thin — business logic lives in the Route
 * Handlers and Supabase Edge Functions, not here.
 *
 * Requirements: 14.2
 */

import { cookies } from 'next/headers'

// ---------------------------------------------------------------------------
// Shared types (mirrors the Supabase table shapes used by admin modules)
// ---------------------------------------------------------------------------

export interface Device {
  id: string
  model: string
  storage_capacity: string
  series: string
  grade: 'A' | 'B' | 'C' | 'Refurbished'
  batch_id: string | null
  quantity_available: number
  quantity_reserved: number
  price_ngn: number
  image_urls: string[]
  video_url: string | null
  status: 'Active' | 'Low Stock' | 'Out of Stock' | 'Archived'
  created_at: string
  updated_at: string
}

export interface Batch {
  id: string
  reference: string
  intake_date: string
  supplier: string
  quantity_received: number
  notes: string | null
  created_by: string | null
  created_at: string
}

export interface Lead {
  id: string
  full_name: string
  business_name: string
  email: string
  phone: string | null
  country: string | null
  status: 'New' | 'In Review' | 'Qualified' | 'Nurturing' | 'Converted' | 'Lost'
  score: number | null
  score_breakdown: Record<string, unknown> | null
  enquiry_count: number
  assigned_admin: string | null
  last_activity_at: string | null
  created_at: string
  updated_at: string
}

export interface Enquiry {
  id: string
  reference: string
  full_name: string
  business_name: string
  email: string
  phone: string | null
  country: string
  delivery_destination: string | null
  device_lines: Array<{
    model: string
    storage: string
    quantity: number
    grade_preference: string
  }>
  notes: string | null
  source_url: string | null
  status: 'New' | 'Linked' | 'Archived'
  lead_id: string | null
  submitted_at: string
}

export interface Quotation {
  id: string
  reference: string
  version: number
  lead_id: string
  created_by: string | null
  approved_by: string | null
  status:
    | 'Draft'
    | 'Pending Approval'
    | 'Approved'
    | 'Sent'
    | 'Accepted'
    | 'Expired'
    | 'Cancelled'
  total_ngn: number
  accept_token: string
  validity_expires_at: string | null
  sent_at: string | null
  accepted_at: string | null
  created_at: string
  updated_at: string
}

export interface Order {
  id: string
  reference: string
  quotation_id: string | null
  lead_id: string
  status: 'Pending Payment' | 'Paid' | 'Dispatched' | 'Complete' | 'Cancelled'
  order_total_ngn: number
  cancellation_reason: string | null
  cancelled_by: string | null
  created_at: string
  updated_at: string
}

export interface Article {
  id: string
  slug: string
  title: string
  category: string
  excerpt: string
  body_md: string
  meta_description: string | null
  estimated_read_time_min: number | null
  featured_image_url: string | null
  author: string
  status:
    | 'Draft'
    | 'Generating'
    | 'Quality Review'
    | 'Needs Review'
    | 'Scheduled'
    | 'Published'
    | 'Needs Refresh'
    | 'Archived'
  topic_id: string | null
  quality_score: number | null
  quality_checks: Record<string, unknown> | null
  scheduled_at: string | null
  published_at: string | null
  refresh_flagged_at: string | null
  created_at: string
  updated_at: string
}

export interface Topic {
  id: string
  keyword: string
  score: number | null
  score_breakdown: Record<string, unknown> | null
  is_duplicate: boolean
  status: 'Candidate' | 'Promoted' | 'Rejected'
  discovered_at: string
  promoted_at: string | null
}

export interface Workflow {
  id: string
  name: string
  trigger_type: 'scheduled' | 'event'
  category: string
  cron_expression: string | null
  status: 'Active' | 'Paused' | 'Disabled'
  is_paused: boolean
  last_run_at: string | null
  last_run_duration_ms: number | null
}

export interface AdminUser {
  id: string
  auth_id: string
  full_name: string
  email: string
  role: 'Viewer' | 'Editor' | 'Approver' | 'Super Admin'
  is_active: boolean
  mfa_enrolled: boolean
  created_at: string
  updated_at: string
}

export interface Setting {
  id: string
  key: string
  value_text: string | null
  value_int: number | null
  value_bool: boolean | null
  description: string | null
  updated_at: string
  updated_by: string | null
}

export interface AnalyticsSummary {
  total_enquiries: number
  enquiry_to_quotation_rate: number
  quotation_to_order_rate: number
  total_order_value_ngn: number
  average_order_size_units: number
  total_published_articles: number
}

// ---------------------------------------------------------------------------
// Internal utility
// ---------------------------------------------------------------------------

/** Build an absolute URL for a Next.js Route Handler path. */
function apiUrl(path: string): string {
  const base =
    process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '') ??
    'http://localhost:3000'
  return `${base}${path}`
}

/**
 * Fetches a JSON resource from an internal API route, forwarding the current
 * request's cookies so server-side auth is preserved.
 *
 * Throws an `Error` with the HTTP status and body text on non-2xx responses.
 */
async function fetchAdmin<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const cookieStore = await cookies()
  const cookieHeader = cookieStore
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ')

  const res = await fetch(apiUrl(path), {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Cookie: cookieHeader,
      ...(options.headers ?? {}),
    },
    // Admin data must always be fresh — no stale cache in Server Components.
    cache: 'no-store',
  })

  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw new Error(`Admin API ${path} returned ${res.status}: ${body}`)
  }

  return res.json() as Promise<T>
}

// ---------------------------------------------------------------------------
// Inventory
// ---------------------------------------------------------------------------

export interface InventoryFilters {
  series?: string
  model?: string
  grade?: string
  status?: string
}

/** List devices, optionally filtered. */
export async function fetchDevices(
  filters: InventoryFilters = {},
): Promise<Device[]> {
  const params = new URLSearchParams(
    Object.entries(filters).filter(([, v]) => Boolean(v)) as [string, string][],
  )
  const qs = params.toString() ? `?${params.toString()}` : ''
  return fetchAdmin<Device[]>(`/api/inventory${qs}`)
}

/** Fetch a single device by ID. */
export async function fetchDevice(id: string): Promise<Device> {
  return fetchAdmin<Device>(`/api/inventory/${id}`)
}

// ---------------------------------------------------------------------------
// Leads / CRM
// ---------------------------------------------------------------------------

export interface LeadFilters {
  status?: string
  search?: string
  assigned_admin?: string
  page?: number
  per_page?: number
}

/** List leads with optional filters. */
export async function fetchLeads(
  filters: LeadFilters = {},
): Promise<{ leads: Lead[]; total: number }> {
  const params = new URLSearchParams(
    Object.entries(filters)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => [k, String(v)]),
  )
  const qs = params.toString() ? `?${params.toString()}` : ''
  return fetchAdmin<{ leads: Lead[]; total: number }>(`/api/leads${qs}`)
}

/** Fetch a single lead by ID. */
export async function fetchLead(id: string): Promise<Lead> {
  return fetchAdmin<Lead>(`/api/leads/${id}`)
}

// ---------------------------------------------------------------------------
// Enquiries
// ---------------------------------------------------------------------------

export interface EnquiryFilters {
  status?: string
  search?: string
  page?: number
  per_page?: number
}

/** List all enquiries (admin view). */
export async function fetchEnquiries(
  filters: EnquiryFilters = {},
): Promise<{ enquiries: Enquiry[]; total: number }> {
  const params = new URLSearchParams(
    Object.entries(filters)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => [k, String(v)]),
  )
  const qs = params.toString() ? `?${params.toString()}` : ''
  return fetchAdmin<{ enquiries: Enquiry[]; total: number }>(
    `/api/enquiries${qs}`,
  )
}

// ---------------------------------------------------------------------------
// Quotations
// ---------------------------------------------------------------------------

/** List quotations, optionally filtered by status. */
export async function fetchQuotations(
  status?: string,
): Promise<Quotation[]> {
  const qs = status ? `?status=${encodeURIComponent(status)}` : ''
  return fetchAdmin<Quotation[]>(`/api/quotations${qs}`)
}

/** Fetch a single quotation with its lines. */
export async function fetchQuotation(id: string): Promise<Quotation> {
  return fetchAdmin<Quotation>(`/api/quotations/${id}`)
}

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------

export interface OrderFilters {
  status?: string
  search?: string
  page?: number
  per_page?: number
}

/** List orders, optionally filtered. */
export async function fetchOrders(
  filters: OrderFilters = {},
): Promise<{ orders: Order[]; total: number }> {
  const params = new URLSearchParams(
    Object.entries(filters)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => [k, String(v)]),
  )
  const qs = params.toString() ? `?${params.toString()}` : ''
  return fetchAdmin<{ orders: Order[]; total: number }>(`/api/orders${qs}`)
}

/** Fetch a single order by ID. */
export async function fetchOrder(id: string): Promise<Order> {
  return fetchAdmin<Order>(`/api/orders/${id}`)
}

// ---------------------------------------------------------------------------
// Content
// ---------------------------------------------------------------------------

export interface ArticleFilters {
  status?: string
  page?: number
  per_page?: number
}

/** List articles with optional status filter. */
export async function fetchArticles(
  filters: ArticleFilters = {},
): Promise<{ articles: Article[]; total: number }> {
  const params = new URLSearchParams(
    Object.entries(filters)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => [k, String(v)]),
  )
  const qs = params.toString() ? `?${params.toString()}` : ''
  return fetchAdmin<{ articles: Article[]; total: number }>(
    `/api/content/articles${qs}`,
  )
}

/** List topic candidates, ordered by score descending. */
export async function fetchTopics(): Promise<Topic[]> {
  return fetchAdmin<Topic[]>('/api/content/topics')
}

// ---------------------------------------------------------------------------
// Automation
// ---------------------------------------------------------------------------

/** List all registered workflows with their latest run status. */
export async function fetchWorkflows(): Promise<Workflow[]> {
  return fetchAdmin<Workflow[]>('/api/automation/workflows')
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

/** Fetch all platform settings. Secret values are masked by the API. */
export async function fetchSettings(): Promise<Setting[]> {
  return fetchAdmin<Setting[]>('/api/settings')
}

// ---------------------------------------------------------------------------
// Admin users
// ---------------------------------------------------------------------------

/** List all admin user accounts. */
export async function fetchAdminUsers(): Promise<AdminUser[]> {
  return fetchAdmin<AdminUser[]>('/api/admin/users')
}

// ---------------------------------------------------------------------------
// Analytics
// ---------------------------------------------------------------------------

export interface AnalyticsFilters {
  from?: string
  to?: string
}

/** Fetch the aggregated analytics summary for the given date range. */
export async function fetchAnalyticsSummary(
  filters: AnalyticsFilters = {},
): Promise<AnalyticsSummary> {
  const params = new URLSearchParams(
    Object.entries(filters).filter(([, v]) => Boolean(v)) as [string, string][],
  )
  const qs = params.toString()
    ? `?summary=true&${params.toString()}`
    : '?summary=true'
  return fetchAdmin<AnalyticsSummary>(`/api/analytics${qs}`)
}
