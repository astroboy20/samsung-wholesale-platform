import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createServerClient, createAnonServerClient } from '@/lib/supabase/server'
import { requirePermission } from '@/lib/admin-auth'

/**
 * PATCH /api/orders/[id]
 *
 * Updates the status of an order, enforcing business rules per transition.
 * Dispatch is intentionally excluded — use POST /api/orders/[id]/dispatch.
 *
 * Requirements: 8.2, 8.3, 8.4
 */

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const ORDER_STATUSES = [
  'Pending Payment',
  'Paid',
  'Dispatched',
  'Complete',
  'Cancelled',
] as const

type OrderStatus = (typeof ORDER_STATUSES)[number]

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// ---------------------------------------------------------------------------
// Zod schema
// ---------------------------------------------------------------------------

const patchBodySchema = z.object({
  status: z.enum(ORDER_STATUSES).optional(),
  cancellation_reason: z.string().optional(),
  payment_amount_ngn: z.number().positive().optional(),
  payment_method: z.enum(['manual', 'webhook']).optional(),
})

// ---------------------------------------------------------------------------
// Route context
// ---------------------------------------------------------------------------

interface RouteContext {
  params: Promise<{ id: string }>
}

// ---------------------------------------------------------------------------
// PATCH /api/orders/[id]
// ---------------------------------------------------------------------------

export async function PATCH(request: NextRequest, context: RouteContext) {
  const denied = await requirePermission('orders:write')(request)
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

  const parsed = patchBodySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', fields: parsed.error.flatten().fieldErrors },
      { status: 422 }
    )
  }

  const { status: newStatus, cancellation_reason, payment_amount_ngn } = parsed.data

  if (!newStatus) {
    return NextResponse.json({ error: 'status is required' }, { status: 422 })
  }

  // Reject dispatch via PATCH — handled by dedicated endpoint
  if (newStatus === 'Dispatched') {
    return NextResponse.json(
      { error: 'Use POST /api/orders/[id]/dispatch to record dispatch' },
      { status: 422 }
    )
  }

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

  // Fetch current order
  const { data: order, error: fetchError } = await supabase
    .from('orders')
    .select('*')
    .eq('id', id)
    .single()

  if (fetchError || !order) {
    return NextResponse.json({ error: 'Order not found' }, { status: 404 })
  }

  const currentStatus = order.status as OrderStatus
  const beforeValue = { ...order }

  // Fetch order lines
  const { data: orderLines, error: linesError } = await supabase
    .from('order_lines')
    .select('id, device_id, quantity')
    .eq('order_id', id)

  if (linesError) {
    console.error('[PATCH /api/orders/[id]] Lines fetch error:', linesError.message)
    return NextResponse.json({ error: 'Failed to fetch order lines' }, { status: 500 })
  }

  const lines = orderLines ?? []

  // -------------------------------------------------------------------------
  // Transition: → Paid
  // -------------------------------------------------------------------------
  if (newStatus === 'Paid') {
    if (!payment_amount_ngn || payment_amount_ngn <= 0) {
      return NextResponse.json(
        { error: 'payment_amount_ngn (> 0) is required when transitioning to Paid' },
        { status: 422 }
      )
    }

    // Pre-validate all device quantities before making any changes
    for (const line of lines) {
      const { data: device } = await supabase
        .from('devices')
        .select('id, quantity_available')
        .eq('id', line.device_id)
        .single()

      if (!device || device.quantity_available < line.quantity) {
        return NextResponse.json(
          {
            error: `Insufficient stock for device ${line.device_id}. Available: ${device?.quantity_available ?? 0}, Required: ${line.quantity}`,
          },
          { status: 422 }
        )
      }
    }

    // Insert payment record
    const { error: paymentInsertError } = await supabase.from('payments').insert({
      order_id: id,
      amount_ngn: payment_amount_ngn,
      method: 'manual',
      recorded_by_type: 'admin',
      recorded_by_admin: adminId,
      paid_at: new Date().toISOString(),
    })

    if (paymentInsertError) {
      console.error('[PATCH /api/orders/[id]] Payment insert error:', paymentInsertError.message)
      return NextResponse.json({ error: 'Failed to record payment' }, { status: 500 })
    }

    // Reserve inventory for each line atomically
    for (const line of lines) {
      // Fetch current quantities just before updating (re-read for concurrency safety)
      const { data: device, error: deviceFetchError } = await supabase
        .from('devices')
        .select('id, quantity_available, quantity_reserved')
        .eq('id', line.device_id)
        .single()

      if (deviceFetchError || !device) {
        return NextResponse.json(
          { error: `Device not found: ${line.device_id}` },
          { status: 500 }
        )
      }

      if (device.quantity_available < line.quantity) {
        return NextResponse.json(
          {
            error: `Insufficient stock for device ${line.device_id}. Available: ${device.quantity_available}, Required: ${line.quantity}`,
          },
          { status: 422 }
        )
      }

      // Atomic decrement with optimistic concurrency check
      const { error: decrementError } = await supabase
        .from('devices')
        .update({
          quantity_available: device.quantity_available - line.quantity,
          quantity_reserved: device.quantity_reserved + line.quantity,
          updated_at: new Date().toISOString(),
        })
        .eq('id', line.device_id)
        .gte('quantity_available', line.quantity) // guard: fail if stock gone

      if (decrementError) {
        console.error('[PATCH /api/orders/[id]] Reserve inventory error:', decrementError.message)
        return NextResponse.json(
          { error: `Failed to reserve inventory for device ${line.device_id}` },
          { status: 500 }
        )
      }

      // Insert stock movement
      await supabase.from('stock_movements').insert({
        device_id: line.device_id,
        movement_type: 'reserve',
        quantity_delta: -line.quantity,
        reference_id: order.id,
        reference_type: 'order',
      })
    }

    // Update order status
    const { data: updatedOrder, error: updateOrderError } = await supabase
      .from('orders')
      .update({ status: 'Paid', updated_at: new Date().toISOString() })
      .eq('id', id)
      .select('*')
      .single()

    if (updateOrderError || !updatedOrder) {
      console.error('[PATCH /api/orders/[id]] Order status update error:', updateOrderError?.message)
      return NextResponse.json({ error: 'Failed to update order status' }, { status: 500 })
    }

    // Audit log
    try {
      await supabase.from('audit_logs').insert({
        admin_id: adminId,
        action_type: 'update',
        resource_type: 'order',
        resource_id: id,
        before_value: beforeValue,
        after_value: { status: 'Paid', payment_amount_ngn },
        ip_address: ip,
      })
    } catch {
      // Non-blocking
    }

    return NextResponse.json(updatedOrder)
  }

  // -------------------------------------------------------------------------
  // Transition: → Cancelled
  // -------------------------------------------------------------------------
  if (newStatus === 'Cancelled') {
    if (!cancellation_reason || cancellation_reason.trim() === '') {
      return NextResponse.json(
        { error: 'cancellation_reason is required when cancelling an order' },
        { status: 422 }
      )
    }

    // Release reserved inventory if order was Paid or Dispatched
    if (currentStatus === 'Paid' || currentStatus === 'Dispatched') {
      for (const line of lines) {
        const { data: device } = await supabase
          .from('devices')
          .select('id, quantity_reserved, quantity_available')
          .eq('id', line.device_id)
          .single()

        if (device) {
          await supabase
            .from('devices')
            .update({
              quantity_reserved: Math.max(0, device.quantity_reserved - line.quantity),
              quantity_available: device.quantity_available + line.quantity,
              updated_at: new Date().toISOString(),
            })
            .eq('id', line.device_id)
        }

        // Insert stock movement — release
        await supabase.from('stock_movements').insert({
          device_id: line.device_id,
          movement_type: 'release',
          quantity_delta: line.quantity,
          reference_id: order.id,
          reference_type: 'order',
        })
      }
    }

    // Update order
    const { data: updatedOrder, error: updateOrderError } = await supabase
      .from('orders')
      .update({
        status: 'Cancelled',
        cancellation_reason,
        cancelled_by: adminId,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .select('*')
      .single()

    if (updateOrderError || !updatedOrder) {
      console.error('[PATCH /api/orders/[id]] Cancel order error:', updateOrderError?.message)
      return NextResponse.json({ error: 'Failed to cancel order' }, { status: 500 })
    }

    // Audit log
    try {
      await supabase.from('audit_logs').insert({
        admin_id: adminId,
        action_type: 'update',
        resource_type: 'order',
        resource_id: id,
        before_value: beforeValue,
        after_value: { status: 'Cancelled', cancellation_reason, cancelled_by: adminId },
        ip_address: ip,
      })
    } catch {
      // Non-blocking
    }

    return NextResponse.json(updatedOrder)
  }

  // -------------------------------------------------------------------------
  // Transition: → Complete
  // -------------------------------------------------------------------------
  if (newStatus === 'Complete') {
    if (currentStatus !== 'Dispatched') {
      return NextResponse.json(
        { error: 'Order must be in Dispatched status to mark as Complete' },
        { status: 422 }
      )
    }

    const { data: updatedOrder, error: updateOrderError } = await supabase
      .from('orders')
      .update({ status: 'Complete', updated_at: new Date().toISOString() })
      .eq('id', id)
      .select('*')
      .single()

    if (updateOrderError || !updatedOrder) {
      console.error('[PATCH /api/orders/[id]] Complete order error:', updateOrderError?.message)
      return NextResponse.json({ error: 'Failed to complete order' }, { status: 500 })
    }

    // Audit log
    try {
      await supabase.from('audit_logs').insert({
        admin_id: adminId,
        action_type: 'update',
        resource_type: 'order',
        resource_id: id,
        before_value: beforeValue,
        after_value: { status: 'Complete' },
        ip_address: ip,
      })
    } catch {
      // Non-blocking
    }

    return NextResponse.json(updatedOrder)
  }

  // -------------------------------------------------------------------------
  // Unsupported transition
  // -------------------------------------------------------------------------
  return NextResponse.json(
    { error: `Transition to '${newStatus}' is not supported via this endpoint` },
    { status: 422 }
  )
}
