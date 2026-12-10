import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { requirePermission } from '@/lib/admin-auth'

/**
 * POST /api/analytics/refresh
 *
 * Triggers a manual refresh of the analytics aggregate.
 * Re-reads live Supabase data and returns updated metrics with a fresh
 * last_refreshed_at timestamp.
 *
 * Requirements: 16.5
 */
export async function POST(request: NextRequest) {
  const denied = await requirePermission('analytics:read')(request)
  if (denied) return denied

  const supabase = createServerClient()

  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()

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
    supabase
      .from('devices')
      .select('quantity_available', { count: 'exact' })
      .neq('status', 'Archived'),

    supabase
      .from('devices')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'Low Stock'),

    supabase
      .from('enquiries')
      .select('id', { count: 'exact', head: true }),

    supabase
      .from('enquiries')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'New'),

    supabase
      .from('enquiries')
      .select('id', { count: 'exact', head: true })
      .gte('submitted_at', sevenDaysAgo),

    supabase
      .from('enquiries')
      .select('submitted_at')
      .gte('submitted_at', sevenDaysAgo),

    supabase
      .from('quotations')
      .select('id', { count: 'exact', head: true })
      .in('status', ['Draft', 'Pending Approval', 'Approved', 'Sent']),

    supabase
      .from('quotations')
      .select('id', { count: 'exact', head: true }),

    supabase
      .from('orders')
      .select('id', { count: 'exact', head: true })
      .not('status', 'in', '("Complete","Cancelled")'),

    supabase
      .from('orders')
      .select('id', { count: 'exact', head: true })
      .gte('created_at', new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()),

    supabase
      .from('orders')
      .select('id, order_total_ngn')
      .neq('status', 'Cancelled'),

    supabase
      .from('order_lines')
      .select('quantity'),

    supabase
      .from('articles')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'Published'),

    supabase
      .from('articles')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'Scheduled'),
  ])

  const deviceRows = (devicesRes.data ?? []) as Array<{ quantity_available: number }>
  const totalUnits = deviceRows.reduce((sum, row) => sum + (row.quantity_available ?? 0), 0)
  const totalSkus = devicesRes.count ?? 0

  const nonCancelledOrders = (ordersNonCancelledRes.data ?? []) as Array<{ id: string; order_total_ngn: number | null }>
  const ordersTotal = nonCancelledOrders.length
  const totalValueNgn = nonCancelledOrders.reduce((sum, o) => sum + (o.order_total_ngn ?? 0), 0)
  const orderLineRows = (orderLinesRes.data ?? []) as Array<{ quantity: number }>
  const totalLineQty = orderLineRows.reduce((sum, l) => sum + (l.quantity ?? 0), 0)
  const avgSizeUnits = ordersTotal > 0 ? totalLineQty / ordersTotal : 0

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

  const last_refreshed_at = new Date().toISOString()

  return NextResponse.json({
    ok: true,
    last_refreshed_at,
    inventory: {
      total_units: totalUnits,
      total_skus: totalSkus,
      low_stock_count: lowStockRes.count ?? 0,
    },
    enquiries: {
      total: enquiriesTotalRes.count ?? 0,
      new_count: enquiriesNewRes.count ?? 0,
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
      published: contentPublishedRes.count ?? 0,
      scheduled: contentScheduledRes.count ?? 0,
    },
  })
}
