import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { google } from 'googleapis'
import { createServerClient } from '@/lib/supabase/server'
import { requirePermission } from '@/lib/admin-auth'
import { getGoogleAuthClient } from '@/lib/google/auth'
import { sanityReadClient } from '@/lib/sanity/client'

// ---------------------------------------------------------------------------
// GSC helpers
// ---------------------------------------------------------------------------

/**
 * Resolves the GSC site URL: settings row `gsc_site_url` first (editable
 * from the admin Settings panel), env var GSC_SITE_URL as fallback.
 */
async function resolveGscSiteUrl(): Promise<string> {
  try {
    const supabase = createServerClient()
    const { data } = await supabase
      .from('settings')
      .select('value_text')
      .eq('key', 'gsc_site_url')
      .single()
    const fromSettings = (data?.value_text ?? '').trim()
    if (fromSettings) return fromSettings
  } catch {
    // Fall through to the env var
  }
  return (process.env.GSC_SITE_URL ?? '').trim()
}

const dateRegex = /^\d{4}-\d{2}-\d{2}$/

const gscParamsSchema = z.object({
  startDate: z.string().regex(dateRegex, 'startDate must be YYYY-MM-DD'),
  endDate: z.string().regex(dateRegex, 'endDate must be YYYY-MM-DD'),
})

interface GscRow {
  keyword: string
  impressions: number
  clicks: number
  position: number
  ctr: number
}

function isoDateString(date: Date): string {
  return date.toISOString().slice(0, 10)
}

function defaultStartDate(): string {
  const d = new Date()
  d.setDate(d.getDate() - 28)
  return isoDateString(d)
}

function defaultEndDate(): string {
  const d = new Date()
  d.setDate(d.getDate() - 1)
  return isoDateString(d)
}

async function handleSeoRequest(
  startDate: string,
  endDate: string
): Promise<NextResponse> {
  const siteUrl = await resolveGscSiteUrl()

  if (!siteUrl) {
    return NextResponse.json({
      rows: [],
      topicGaps: [],
      dateRange: { startDate, endDate },
      error: 'GSC site URL is not configured — set it in Admin Settings (Google Search Console Site URL) or as GSC_SITE_URL',
    })
  }

  let gscRows: GscRow[] = []

  try {
    const auth = getGoogleAuthClient()
    const searchconsole = google.webmasters({ version: 'v3', auth })

    const response = await searchconsole.searchanalytics.query({
      siteUrl,
      requestBody: {
        startDate,
        endDate,
        dimensions: ['query'],
        rowLimit: 500,
      },
    })

    gscRows = (response.data.rows ?? []).map((row) => ({
      keyword: (row.keys ?? [])[0] ?? '',
      impressions: row.impressions ?? 0,
      clicks: row.clicks ?? 0,
      position: row.position ?? 0,
      ctr: row.ctr ?? 0,
    }))
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[GET /api/analytics?type=seo] GSC error:', message)
    return NextResponse.json({
      rows: [],
      topicGaps: [],
      dateRange: { startDate, endDate },
      error: message,
    })
  }

  // Topic gap detection — fetch published article titles from Supabase
  const supabase = createServerClient()
  const { data: articleRows } = await supabase
    .from('articles')
    .select('title')
    .eq('status', 'Published')

  const publishedTitles: string[] = (articleRows ?? [])
    .map((r: { title: string }) => (r.title ?? '').toLowerCase())

  const topicGaps: GscRow[] = gscRows.filter((row) => {
    if (row.impressions <= 100) return false
    const kw = row.keyword.toLowerCase()
    return !publishedTitles.some((title) => title.includes(kw))
  })

  return NextResponse.json({
    rows: gscRows,
    topicGaps,
    dateRange: { startDate, endDate },
  })
}

// ---------------------------------------------------------------------------
// Route handler
// ---------------------------------------------------------------------------

/**
 * GET /api/analytics?summary=true
 * GET /api/analytics?type=seo[&startDate=YYYY-MM-DD&endDate=YYYY-MM-DD]
 *
 * Returns aggregated summary metrics or GSC SEO data.
 *
 * Requirements: 16.2, 10.1, 10.2
 */
export async function GET(request: NextRequest) {
  const denied = await requirePermission('analytics:read')(request)
  if (denied) return denied

  const { searchParams } = request.nextUrl

  // ── SEO / GSC branch ──────────────────────────────────────────────────────
  if (searchParams.get('type') === 'seo') {
    const rawStart = searchParams.get('startDate') ?? defaultStartDate()
    const rawEnd = searchParams.get('endDate') ?? defaultEndDate()

    const parsed = gscParamsSchema.safeParse({ startDate: rawStart, endDate: rawEnd })
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.errors[0]?.message ?? 'Invalid date parameters' },
        { status: 400 }
      )
    }

    return handleSeoRequest(parsed.data.startDate, parsed.data.endDate)
  }

  // ── Summary branch ────────────────────────────────────────────────────────
  if (searchParams.get('summary') !== 'true') {
    return NextResponse.json(
      { error: 'Only ?summary=true or ?type=seo is supported' },
      { status: 400 }
    )
  }

  const supabase = createServerClient()

  // Daily enquiry counts: last 7 days
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()

  // Run all aggregation queries in parallel
  const [
    devicesRes,
    lowStockRes,
    enquiriesTotalRes,
    enquiriesNewRes,
    enquiriesWeekRes,
    enquiriesDailyRes,
    quotationsPendingRes,
    quotationsTotalRes,
    ordersActiveRes,
    ordersWeekRes,
    ordersNonCancelledRes,
    orderLinesRes,
    contentPublishedRes,
    contentScheduledRes,
  ] = await Promise.all([
    // Inventory: total_units and total_skus (non-Archived)
    supabase
      .from('devices')
      .select('quantity_available', { count: 'exact' })
      .neq('status', 'Archived'),

    // Inventory: low_stock_count
    supabase
      .from('devices')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'Low Stock'),

    // Enquiries: total
    supabase
      .from('enquiries')
      .select('id', { count: 'exact', head: true }),

    // Enquiries: new_count
    supabase
      .from('enquiries')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'New'),

    // Enquiries: this_week (last 7 days)
    supabase
      .from('enquiries')
      .select('id', { count: 'exact', head: true })
      .gte('submitted_at', sevenDaysAgo),

    // Enquiries: daily breakdown for last 7 days
    supabase
      .from('enquiries')
      .select('submitted_at')
      .gte('submitted_at', sevenDaysAgo),

    // Quotations: pending (Draft | Pending Approval | Approved | Sent)
    supabase
      .from('quotations')
      .select('id', { count: 'exact', head: true })
      .in('status', ['Draft', 'Pending Approval', 'Approved', 'Sent']),

    // Quotations: total_created (all statuses)
    supabase
      .from('quotations')
      .select('id', { count: 'exact', head: true }),

    // Orders: active (not Complete or Cancelled)
    supabase
      .from('orders')
      .select('id', { count: 'exact', head: true })
      .not('status', 'in', '("Complete","Cancelled")'),

    // Orders: this_week
    supabase
      .from('orders')
      .select('id', { count: 'exact', head: true })
      .gte('created_at', new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()),

    // Orders: non-cancelled (for total, total_value_ngn, avg_size)
    supabase
      .from('orders')
      .select('id, order_total_ngn')
      .neq('status', 'Cancelled'),

    // Order lines: quantity for avg order size (all lines)
    supabase
      .from('order_lines')
      .select('quantity'),

    // Content: published (Sanity)
    sanityReadClient.fetch<number>(
      `count(*[_type == "blogPost" && editorialStatus in ["published", "approved"]])`
    ).catch(() => 0),

    // Content: scheduled (Sanity — posts with a future publishedAt)
    sanityReadClient.fetch<number>(
      `count(*[_type == "blogPost" && editorialStatus == "scheduled"])`
    ).catch(() => 0),
  ])

  // Log any errors but don't fail the request — degrade gracefully
  for (const [name, res] of [
    ['devices', devicesRes],
    ['lowStock', lowStockRes],
    ['enquiriesTotal', enquiriesTotalRes],
    ['enquiriesNew', enquiriesNewRes],
    ['enquiriesWeek', enquiriesWeekRes],
    ['enquiriesDaily', enquiriesDailyRes],
    ['quotationsPending', quotationsPendingRes],
    ['quotationsTotal', quotationsTotalRes],
    ['ordersActive', ordersActiveRes],
    ['ordersWeek', ordersWeekRes],
    ['ordersNonCancelled', ordersNonCancelledRes],
    ['orderLines', orderLinesRes],
  ] as const) {
    if ((res as { error: { message: string } | null }).error) {
      console.error(
        `[GET /api/analytics] Query error (${name}):`,
        (res as { error: { message: string } | null }).error!.message
      )
    }
  }

  // Sum quantity_available for total_units
  const deviceRows = (devicesRes.data ?? []) as Array<{ quantity_available: number }>
  const totalUnits = deviceRows.reduce((sum, row) => sum + (row.quantity_available ?? 0), 0)
  const totalSkus = devicesRes.count ?? 0

  // Orders: total (non-cancelled), total_value_ngn, avg_size_units
  const nonCancelledOrders = (ordersNonCancelledRes.data ?? []) as Array<{ id: string; order_total_ngn: number | null }>
  const ordersTotal = nonCancelledOrders.length
  const totalValueNgn = nonCancelledOrders.reduce((sum, o) => sum + (o.order_total_ngn ?? 0), 0)
  const orderLineRows = (orderLinesRes.data ?? []) as Array<{ quantity: number }>
  const totalLineQty = orderLineRows.reduce((sum, l) => sum + (l.quantity ?? 0), 0)
  const avgSizeUnits = ordersTotal > 0 ? totalLineQty / ordersTotal : 0

  // Daily enquiry counts — bucket by day
  const dailyEnquiryRows = (enquiriesDailyRes.data ?? []) as Array<{ submitted_at: string }>
  const dailyMap: Record<string, number> = {}
  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.now() - i * 24 * 60 * 60 * 1000)
    const key = d.toISOString().slice(0, 10)
    dailyMap[key] = 0
  }
  for (const row of dailyEnquiryRows) {
    const key = row.submitted_at?.slice(0, 10)
    if (key && key in dailyMap) {
      dailyMap[key]++
    }
  }
  const dailyCounts = Object.entries(dailyMap).map(([date, count]) => ({ date, count }))

  return NextResponse.json({
    inventory: {
      total_units: totalUnits,
      total_skus: totalSkus,
      low_stock_count: lowStockRes.count ?? 0,
    },
    enquiries: {
      total: enquiriesTotalRes.count ?? 0,
      // All enquiries are inserted as 'Linked' (not 'New'), so use total count
      new_count: enquiriesTotalRes.count ?? 0,
      this_week: enquiriesWeekRes.count ?? 0,
      daily_counts: dailyCounts,
    },
    quotations: {
      pending: quotationsPendingRes.count ?? 0,
      total_created: quotationsTotalRes.count ?? 0,
    },
    orders: {
      active: ordersActiveRes.count ?? 0,
      this_week: ordersWeekRes.count ?? 0,
      total: ordersTotal,
      total_value_ngn: totalValueNgn,
      avg_size_units: avgSizeUnits,
    },
    content: {
      // Sourced from Sanity — contentPublishedRes and contentScheduledRes are plain numbers
      published: typeof contentPublishedRes === 'number' ? contentPublishedRes : 0,
      scheduled: typeof contentScheduledRes === 'number' ? contentScheduledRes : 0,
    },
    last_refreshed_at: new Date().toISOString(),
  })
}
