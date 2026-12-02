import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { requirePermission } from '@/lib/admin-auth'

/**
 * GET /api/analytics?summary=true
 *
 * Returns aggregated summary metrics for the admin overview dashboard.
 * Only the `?summary=true` variant is supported; any other call returns 400.
 *
 * Requirements: 16.2
 */
export async function GET(request: NextRequest) {
  const denied = await requirePermission('analytics:read')(request)
  if (denied) return denied

  const { searchParams } = request.nextUrl

  if (searchParams.get('summary') !== 'true') {
    return NextResponse.json(
      { error: 'Only ?summary=true is supported' },
      { status: 400 }
    )
  }

  const supabase = createServerClient()

  // Run all aggregation queries in parallel
  const [
    devicesRes,
    lowStockRes,
    enquiriesTotalRes,
    enquiriesNewRes,
    enquiriesWeekRes,
    quotationsPendingRes,
    ordersActiveRes,
    ordersWeekRes,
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
      .gte('created_at', new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()),

    // Quotations: pending (Draft | Pending Approval | Approved | Sent)
    supabase
      .from('quotations')
      .select('id', { count: 'exact', head: true })
      .in('status', ['Draft', 'Pending Approval', 'Approved', 'Sent']),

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

    // Content: published
    supabase
      .from('articles')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'Published'),

    // Content: scheduled
    supabase
      .from('articles')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'Scheduled'),
  ])

  // Log any errors but don't fail the request — degrade gracefully
  for (const [name, res] of [
    ['devices', devicesRes],
    ['lowStock', lowStockRes],
    ['enquiriesTotal', enquiriesTotalRes],
    ['enquiriesNew', enquiriesNewRes],
    ['enquiriesWeek', enquiriesWeekRes],
    ['quotationsPending', quotationsPendingRes],
    ['ordersActive', ordersActiveRes],
    ['ordersWeek', ordersWeekRes],
    ['contentPublished', contentPublishedRes],
    ['contentScheduled', contentScheduledRes],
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

  return NextResponse.json({
    inventory: {
      total_units: totalUnits,
      total_skus: totalSkus,
      low_stock_count: lowStockRes.count ?? 0,
    },
    enquiries: {
      total: enquiriesTotalRes.count ?? 0,
      new_count: enquiriesNewRes.count ?? 0,
      this_week: enquiriesWeekRes.count ?? 0,
    },
    quotations: {
      pending: quotationsPendingRes.count ?? 0,
    },
    orders: {
      active: ordersActiveRes.count ?? 0,
      this_week: ordersWeekRes.count ?? 0,
    },
    content: {
      published: contentPublishedRes.count ?? 0,
      scheduled: contentScheduledRes.count ?? 0,
    },
  })
}
