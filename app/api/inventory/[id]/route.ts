import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createServerClient, createAnonServerClient } from '@/lib/supabase/server'
import { requirePermission } from '@/lib/admin-auth'

interface RouteContext {
  params: Promise<{ id: string }>
}

// ---------------------------------------------------------------------------
// Zod schema for PATCH body
// ---------------------------------------------------------------------------

const devicePatchSchema = z
  .object({
    model:              z.string().min(1).optional(),
    storage_capacity:   z.string().min(1).optional(),
    series:             z.string().min(1).optional(),
    grade:              z.enum(['A', 'B', 'C', 'Refurbished']).optional(),
    price_ngn:          z.number().int().min(1).optional(),
    image_urls:         z.array(z.string().url()).optional(),
    video_url:          z.string().url().optional().nullable(),
    status:             z.enum(['Active', 'Low Stock', 'Out of Stock', 'Archived']).optional(),
    quantity_available: z.number().int().min(0).optional(),
    quantity_reserved:  z.number().int().min(0).optional(),
    movement_reason:    z.string().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, { message: 'No fields to update' })

type DevicePatchInput = z.infer<typeof devicePatchSchema>

// ---------------------------------------------------------------------------
// PATCH /api/inventory/[id]
// ---------------------------------------------------------------------------

/**
 * PATCH /api/inventory/[id]
 *
 * Updates a device SKU. Performs a quantity guard to prevent negative stock.
 * Inserts a stock_movements row whenever quantity_available or quantity_reserved
 * changes. Writes an audit log entry on success.
 *
 * Requirements: 1.4, 1.5, 1.6, 14.5
 */
export async function PATCH(request: NextRequest, context: RouteContext) {
  // Auth guard
  const denied = await requirePermission('inventory:write')(request)
  if (denied) return denied

  const { id } = await context.params

  if (!id || typeof id !== 'string') {
    return NextResponse.json({ error: 'Missing or invalid device id' }, { status: 400 })
  }

  // Parse and validate request body
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const parsed = devicePatchSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    )
  }

  const data: DevicePatchInput = parsed.data
  const supabase = createServerClient()

  // Fetch the current device
  const { data: currentDevice, error: fetchError } = await supabase
    .from('devices')
    .select('*')
    .eq('id', id)
    .single()

  if (fetchError || !currentDevice) {
    return NextResponse.json({ error: 'Device not found' }, { status: 404 })
  }

  // Quantity guard: reject if quantity_available would go negative
  if (data.quantity_available !== undefined && data.quantity_available < 0) {
    return NextResponse.json({ error: 'Quantity cannot be negative' }, { status: 422 })
  }

  // Build the update payload (only include provided fields)
  const updatePayload: Record<string, unknown> = { updated_at: new Date().toISOString() }

  if (data.model !== undefined)              updatePayload.model = data.model
  if (data.storage_capacity !== undefined)   updatePayload.storage_capacity = data.storage_capacity
  if (data.series !== undefined)             updatePayload.series = data.series
  if (data.grade !== undefined)              updatePayload.grade = data.grade
  if (data.price_ngn !== undefined)          updatePayload.price_ngn = data.price_ngn
  if (data.image_urls !== undefined)         updatePayload.image_urls = data.image_urls
  if ('video_url' in data)                   updatePayload.video_url = data.video_url ?? null
  if (data.status !== undefined)             updatePayload.status = data.status
  if (data.quantity_available !== undefined) updatePayload.quantity_available = data.quantity_available
  if (data.quantity_reserved !== undefined)  updatePayload.quantity_reserved = data.quantity_reserved

  // Perform the UPDATE
  const { data: updatedDevice, error: updateError } = await supabase
    .from('devices')
    .update(updatePayload)
    .eq('id', id)
    .select()
    .single()

  if (updateError || !updatedDevice) {
    console.error('[PATCH /api/inventory/[id]] Failed to update device:', updateError?.message)
    return NextResponse.json({ error: 'Failed to update device' }, { status: 500 })
  }

  // Re-fetch guard: verify quantity_available did not go negative after the update
  // (guards against concurrent writes — pragmatic substitute for a serializable transaction)
  if (data.quantity_available !== undefined) {
    const { data: reFetched } = await supabase
      .from('devices')
      .select('quantity_available')
      .eq('id', id)
      .single()

    if (reFetched && reFetched.quantity_available < 0) {
      // Roll back the quantity change
      await supabase
        .from('devices')
        .update({
          quantity_available: currentDevice.quantity_available,
          updated_at: new Date().toISOString(),
        })
        .eq('id', id)

      return NextResponse.json(
        { error: 'Quantity update rejected: would result in negative stock (concurrent write detected)' },
        { status: 422 }
      )
    }
  }

  // Insert a stock_movements row if any quantity changed
  const quantityAvailableChanged =
    data.quantity_available !== undefined &&
    data.quantity_available !== currentDevice.quantity_available

  const quantityReservedChanged =
    data.quantity_reserved !== undefined &&
    data.quantity_reserved !== currentDevice.quantity_reserved

  if (quantityAvailableChanged || quantityReservedChanged) {
    const quantityDelta = quantityAvailableChanged
      ? (data.quantity_available as number) - currentDevice.quantity_available
      : (data.quantity_reserved as number) - currentDevice.quantity_reserved

    const { error: movementError } = await supabase.from('stock_movements').insert({
      device_id:      id,
      movement_type:  'adjustment',
      quantity_delta: quantityDelta,
      reason:         data.movement_reason ?? 'Admin adjustment',
    })

    if (movementError) {
      console.error(
        '[PATCH /api/inventory/[id]] Failed to insert stock_movements:',
        movementError.message
      )
      // Non-fatal: continue and return the updated device
    }
  }

  // Audit log (best-effort, non-blocking)
  try {
    const anonClient = await createAnonServerClient()
    const {
      data: { user },
    } = await anonClient.auth.getUser()

    let adminId: string | null = null
    if (user) {
      const { data: adminUser } = await supabase
        .from('admin_users')
        .select('id')
        .eq('auth_id', user.id)
        .single()
      if (adminUser) adminId = adminUser.id
    }

    const ip =
      request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
      request.headers.get('x-real-ip') ??
      null

    await supabase.from('audit_logs').insert({
      admin_id:      adminId,
      action_type:   'update',
      resource_type: 'device',
      resource_id:   id,
      before_value:  currentDevice,
      after_value:   updatedDevice,
      ip_address:    ip,
    })
  } catch {
    // Non-blocking — audit failure must not affect the response
  }

  return NextResponse.json(updatedDevice, { status: 200 })
}

// ---------------------------------------------------------------------------
// DELETE /api/inventory/[id]
// ---------------------------------------------------------------------------

/**
 * DELETE /api/inventory/[id]
 *
 * Soft-deletes a device by setting its status to 'Archived'.
 * Writes an audit log entry on success.
 *
 * Requirements: 1.4, 1.5, 14.5
 */
export async function DELETE(request: NextRequest, context: RouteContext) {
  // Auth guard
  const denied = await requirePermission('inventory:delete')(request)
  if (denied) return denied

  const { id } = await context.params

  if (!id || typeof id !== 'string') {
    return NextResponse.json({ error: 'Missing or invalid device id' }, { status: 400 })
  }

  const supabase = createServerClient()

  // Fetch current device to capture before_value for the audit log
  const { data: currentDevice, error: fetchError } = await supabase
    .from('devices')
    .select('*')
    .eq('id', id)
    .single()

  if (fetchError || !currentDevice) {
    return NextResponse.json({ error: 'Device not found' }, { status: 404 })
  }

  // Soft delete: set status = 'Archived'
  const { error: updateError } = await supabase
    .from('devices')
    .update({ status: 'Archived', updated_at: new Date().toISOString() })
    .eq('id', id)

  if (updateError) {
    console.error('[DELETE /api/inventory/[id]] Failed to archive device:', updateError.message)
    return NextResponse.json({ error: 'Failed to archive device' }, { status: 500 })
  }

  // Audit log (best-effort, non-blocking)
  try {
    const anonClient = await createAnonServerClient()
    const {
      data: { user },
    } = await anonClient.auth.getUser()

    let adminId: string | null = null
    if (user) {
      const { data: adminUser } = await supabase
        .from('admin_users')
        .select('id')
        .eq('auth_id', user.id)
        .single()
      if (adminUser) adminId = adminUser.id
    }

    const ip =
      request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
      request.headers.get('x-real-ip') ??
      null

    await supabase.from('audit_logs').insert({
      admin_id:      adminId,
      action_type:   'delete',
      resource_type: 'device',
      resource_id:   id,
      before_value:  currentDevice,
      after_value:   { status: 'Archived' },
      ip_address:    ip,
    })
  } catch {
    // Non-blocking — audit failure must not affect the response
  }

  return NextResponse.json({ success: true, id }, { status: 200 })
}
