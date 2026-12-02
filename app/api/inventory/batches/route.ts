import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createServerClient, createAnonServerClient } from '@/lib/supabase/server'
import { requirePermission } from '@/lib/admin-auth'

/**
 * POST /api/inventory/batches
 *
 * Creates a new stock intake batch together with its device lines and
 * corresponding stock_movements rows. Writes an audit log entry on success.
 *
 * Requirements: 1.2
 */

// ---------------------------------------------------------------------------
// Schema
// ---------------------------------------------------------------------------

const batchCreateSchema = z.object({
  reference: z.string().optional(),
  intake_date: z.string().min(1),
  supplier: z.string().min(1),
  notes: z.string().optional().nullable(),
  device_lines: z
    .array(
      z.object({
        model: z.string().min(1),
        storage_capacity: z.string().min(1),
        series: z.string().min(1),
        grade: z.enum(['A', 'B', 'C', 'Refurbished']),
        quantity: z.number().int().min(1),
        price_ngn: z.number().int().min(1),
        video_url: z.string().url().optional().nullable(),
        image_urls: z.array(z.string().url()).default([]),
      }),
    )
    .min(1, 'At least one device line is required'),
})

// ---------------------------------------------------------------------------
// Reference generator
// ---------------------------------------------------------------------------

function generateBatchRef(): string {
  const date = new Date().toISOString().slice(0, 10).replace(/-/g, '')
  const hex = Math.floor(Math.random() * 0xffff)
    .toString(16)
    .padStart(4, '0')
  return `B-${date}-${hex}`
}

// ---------------------------------------------------------------------------
// Handler
// ---------------------------------------------------------------------------

export async function POST(request: NextRequest) {
  // 1. Auth guard
  const denied = await requirePermission('batches:write')(request)
  if (denied) return denied

  // 2. Parse and validate body
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const parsed = batchCreateSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', details: parsed.error.flatten().fieldErrors },
      { status: 400 },
    )
  }

  const { reference, intake_date, supplier, notes, device_lines } = parsed.data
  const batchReference = reference?.trim() || generateBatchRef()

  const supabase = createServerClient()

  // 3. Resolve admin user id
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
    // Non-blocking — proceed without created_by
  }

  // 4. Derive total quantity from device lines
  const quantity_received = device_lines.reduce((sum, line) => sum + line.quantity, 0)

  // 5. INSERT batches row
  const { data: batch, error: batchError } = await supabase
    .from('batches')
    .insert({
      reference: batchReference,
      intake_date,
      supplier,
      quantity_received,
      notes: notes ?? null,
      created_by: adminId,
    })
    .select()
    .single()

  if (batchError || !batch) {
    console.error('[POST /api/inventory/batches] Failed to create batch:', batchError?.message)
    return NextResponse.json({ error: 'Failed to create batch' }, { status: 500 })
  }

  // 6. INSERT devices rows
  const insertedDevices: Record<string, unknown>[] = []

  for (const line of device_lines) {
    const { data: device, error: deviceError } = await supabase
      .from('devices')
      .insert({
        model: line.model,
        storage_capacity: line.storage_capacity,
        series: line.series,
        grade: line.grade,
        batch_id: batch.id,
        quantity_available: line.quantity,
        quantity_reserved: 0,
        price_ngn: line.price_ngn,
        image_urls: line.image_urls,
        video_url: line.video_url ?? null,
        status: 'Active',
      })
      .select()
      .single()

    if (deviceError || !device) {
      console.error(
        '[POST /api/inventory/batches] Failed to insert device:',
        deviceError?.message,
      )
      return NextResponse.json({ error: 'Failed to create device' }, { status: 500 })
    }

    insertedDevices.push(device)

    // 7. INSERT stock_movements row for this device
    const { error: movementError } = await supabase.from('stock_movements').insert({
      device_id: device.id,
      movement_type: 'intake',
      quantity_delta: line.quantity,
      reason: 'Stock intake',
      reference_id: batch.id,
      reference_type: 'batch',
    })

    if (movementError) {
      console.error(
        '[POST /api/inventory/batches] Failed to insert stock movement:',
        movementError.message,
      )
      // Non-fatal — log but continue
    }
  }

  // 8. INSERT audit log (best-effort)
  try {
    const ip =
      request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
      request.headers.get('x-real-ip') ??
      null

    await supabase.from('audit_logs').insert({
      admin_id: adminId,
      action_type: 'create',
      resource_type: 'batch',
      resource_id: batch.id,
      before_value: null,
      after_value: batch,
      ip_address: ip,
    })
  } catch {
    // Non-blocking — audit failure must not affect the response
  }

  // 9. Return success
  return NextResponse.json({ batch, devices: insertedDevices }, { status: 201 })
}
