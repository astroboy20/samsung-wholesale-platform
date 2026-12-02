import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createServerClient, createAnonServerClient } from '@/lib/supabase/server'
import { requirePermission } from '@/lib/admin-auth'

/**
 * POST /api/orders/[id]/dispatch
 *
 * Records a dispatch for a Paid order: creates a dispatch_records row,
 * updates order status to Dispatched, decrements device quantity_reserved,
 * inserts stock_movements, and enqueues a dispatch confirmation email via pgmq.
 *
 * Requirements: 8.5
 */

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// ---------------------------------------------------------------------------
// Zod schema
// ---------------------------------------------------------------------------

const dispatchBodySchema = z.object({
  quantity_dispatched: z.number().int().min(1, 'quantity_dispatched must be at least 1'),
  tracking_reference: z.string().optional(),
  carrier: z.string().optional(),
})

// ---------------------------------------------------------------------------
// Route context
// ---------------------------------------------------------------------------

interface RouteContext {
  params: Promise<{ id: string }>
}

// ---------------------------------------------------------------------------
// POST /api/orders/[id]/dispatch
// ---------------------------------------------------------------------------

export async function POST(request: NextRequest, context: RouteContext) {
  const denied = await requirePermission('dispatch:write')(request)
  if (denied) return denied

  const { id } = await context.params

  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: 'Invalid order ID' }, { status: 400 })
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const parsed = dispatchBodySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', fields: parsed.error.flatten().fieldErrors },
      { status: 422 }
    )
  }

  const { quantity_dispatched, tracking_reference, carrier } = parsed.data

  const supabase = createServerClient()

  // Resolve admin user ID
  let adminId: string | null = null
  try {
    const anonClient = await createAnonServerClient()
    const {
      data: { user },
    } = await anonClient.auth.getUser()
    if (user) {
      const { data: adminUser } = await supabase
        .from('admin_users')
        .select('id')
        .eq('auth_id', user.id)
        .single()
      if (adminUser) adminId = adminUser.id
    }
  } catch {
    // Non-blocking
  }

  const ip =
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    request.headers.get('x-real-ip') ??
    null

  // Fetch order
  const { data: order, error: fetchError } = await supabase
    .from('orders')
    .select('*')
    .eq('id', id)
    .single()

  if (fetchError || !order) {
    return NextResponse.json({ error: 'Order not found' }, { status: 404 })
  }

  if (order.status !== 'Paid') {
    return NextResponse.json(
      { error: 'Order must be in Paid status to dispatch' },
      { status: 422 }
    )
  }

  // Fetch order lines
  const { data: orderLines, error: linesError } = await supabase
    .from('order_lines')
    .select('id, device_id, quantity')
    .eq('order_id', id)

  if (linesError) {
    console.error('[POST /api/orders/[id]/dispatch] Lines fetch error:', linesError.message)
    return NextResponse.json({ error: 'Failed to fetch order lines' }, { status: 500 })
  }

  const lines = orderLines ?? []
  const now = new Date().toISOString()

  // Insert dispatch_records row
  const { data: dispatchRecord, error: dispatchInsertError } = await supabase
    .from('dispatch_records')
    .insert({
      order_id: id,
      quantity_dispatched,
      tracking_reference: tracking_reference ?? null,
      carrier: carrier ?? null,
      dispatched_by: adminId,
      dispatched_at: now,
    })
    .select('*')
    .single()

  if (dispatchInsertError || !dispatchRecord) {
    console.error('[POST /api/orders/[id]/dispatch] Dispatch insert error:', dispatchInsertError?.message)
    return NextResponse.json({ error: 'Failed to create dispatch record' }, { status: 500 })
  }

  // Update order status to Dispatched
  const { data: updatedOrder, error: orderUpdateError } = await supabase
    .from('orders')
    .update({ status: 'Dispatched', updated_at: now })
    .eq('id', id)
    .select('*')
    .single()

  if (orderUpdateError || !updatedOrder) {
    console.error('[POST /api/orders/[id]/dispatch] Order update error:', orderUpdateError?.message)
    return NextResponse.json({ error: 'Failed to update order status' }, { status: 500 })
  }

  // Decrement quantity_reserved for each order line and insert stock_movements
  for (const line of lines) {
    const { data: device } = await supabase
      .from('devices')
      .select('id, quantity_reserved')
      .eq('id', line.device_id)
      .single()

    if (device) {
      await supabase
        .from('devices')
        .update({
          quantity_reserved: Math.max(0, device.quantity_reserved - line.quantity),
          updated_at: now,
        })
        .eq('id', line.device_id)
    }

    // Insert stock movement — dispatch
    await supabase.from('stock_movements').insert({
      device_id: line.device_id,
      movement_type: 'dispatch',
      quantity_delta: -line.quantity,
      reference_id: order.id,
      reference_type: 'order',
    })
  }

  // Enqueue dispatch confirmation email via pgmq (non-blocking — failure is logged only)
  try {
    const pgmqPayload = JSON.stringify({
      order_id: id,
      tracking_reference: tracking_reference ?? null,
      carrier: carrier ?? null,
    })

    await supabase.rpc('pgmq_send', {
      queue_name: 'dispatch-confirmation',
      message: pgmqPayload,
    })
  } catch (err) {
    console.warn(
      '[POST /api/orders/[id]/dispatch] pgmq enqueue warning (non-fatal):',
      err instanceof Error ? err.message : String(err)
    )
  }

  // Audit log
  try {
    await supabase.from('audit_logs').insert({
      admin_id: adminId,
      action_type: 'update',
      resource_type: 'order',
      resource_id: id,
      before_value: { status: order.status },
      after_value: {
        status: 'Dispatched',
        dispatch_record_id: dispatchRecord.id,
        tracking_reference: tracking_reference ?? null,
        carrier: carrier ?? null,
      },
      ip_address: ip,
    })
  } catch {
    // Non-blocking
  }

  return NextResponse.json(
    { dispatch_record: dispatchRecord, order: updatedOrder },
    { status: 201 }
  )
}
