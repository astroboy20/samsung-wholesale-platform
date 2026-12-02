import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createServerClient, createAnonServerClient } from '@/lib/supabase/server'
import { requirePermission } from '@/lib/admin-auth'

/**
 * GET /api/inventory
 *
 * Returns a JSON array of device SKUs from Supabase, filtered by optional
 * query parameters. Excludes Archived devices by default unless `status` is
 * explicitly supplied.
 *
 * Query parameters (all optional):
 *   series  — filter by series  (e.g. "S Series")
 *   model   — partial model name match (case-insensitive)
 *   grade   — filter by grade   (A | B | C | Refurbished)
 *   status  — filter by status  (Active | Low Stock | Out of Stock | Archived)
 *
 * Requirements: 2.2, 2.3
 */

const querySchema = z.object({
  series: z.string().optional(),
  model:  z.string().optional(),
  grade:  z.enum(['A', 'B', 'C', 'Refurbished']).optional(),
  status: z.enum(['Active', 'Low Stock', 'Out of Stock', 'Archived']).optional(),
})

export async function GET(request: NextRequest) {
  // Parse and validate query parameters
  const { searchParams } = request.nextUrl
  const rawParams = {
    series: searchParams.get('series') ?? undefined,
    model:  searchParams.get('model')  ?? undefined,
    grade:  searchParams.get('grade')  ?? undefined,
    status: searchParams.get('status') ?? undefined,
  }

  const parsed = querySchema.safeParse(rawParams)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid query parameters', details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    )
  }

  const { series, model, grade, status } = parsed.data

  const supabase = createServerClient()

  let query = supabase.from('devices').select('*')

  // If no explicit status filter, exclude Archived devices (public catalogue default)
  if (status) {
    query = query.eq('status', status)
  } else {
    query = query.neq('status', 'Archived')
  }

  if (series) query = query.eq('series', series)
  if (grade)  query = query.eq('grade', grade)
  // ilike provides case-insensitive partial match for model name (Req 2.3)
  if (model)  query = query.ilike('model', `%${model}%`)

  // The (series, status) index on devices ensures this query executes well within 400 ms (Req 2.2)
  query = query.order('series').order('model')

  const { data, error } = await query

  if (error) {
    console.error('[GET /api/inventory] Supabase error:', error.message)
    return NextResponse.json(
      { error: 'Failed to fetch inventory' },
      { status: 500 }
    )
  }

  return NextResponse.json(data, {
    headers: {
      // Allow client-side caching for up to 30 s but always revalidate
      'Cache-Control': 'public, max-age=30, stale-while-revalidate=60',
    },
  })
}

// ---------------------------------------------------------------------------
// POST /api/inventory
// ---------------------------------------------------------------------------

/**
 * POST /api/inventory
 *
 * Creates a new device SKU. Optionally creates or re-uses an existing batch.
 * Writes an audit log entry on success.
 *
 * Requirements: 1.1, 1.2, 14.5
 */

const deviceCreateSchema = z.object({
  model: z.string().min(1),
  storage_capacity: z.string().min(1),
  series: z.string().min(1),
  grade: z.enum(['A', 'B', 'C', 'Refurbished']),
  quantity_available: z.number().int().min(0).default(0),
  price_ngn: z.number().int().min(1),
  image_urls: z.array(z.string().url()).default([]),
  video_url: z.string().url().optional().nullable(),
  status: z.enum(['Active', 'Low Stock', 'Out of Stock', 'Archived']).default('Active'),
  batch_reference: z.string().optional(),
  batch_intake_date: z.string().optional(),
  batch_supplier: z.string().optional(),
  batch_quantity_received: z.number().int().min(1).optional(),
  batch_notes: z.string().optional().nullable(),
})

type DeviceCreateInput = z.infer<typeof deviceCreateSchema>

export async function POST(request: NextRequest) {
  // Auth guard
  const denied = await requirePermission('inventory:write')(request)
  if (denied) return denied

  // Parse and validate request body
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const parsed = deviceCreateSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    )
  }

  const data: DeviceCreateInput = parsed.data
  const supabase = createServerClient()

  // Resolve batch_id if batch_reference is provided
  let batch_id: string | null = null
  if (data.batch_reference) {
    // Try to find an existing batch with this reference
    const { data: existingBatch } = await supabase
      .from('batches')
      .select('id')
      .eq('reference', data.batch_reference)
      .single()

    if (existingBatch) {
      batch_id = existingBatch.id
    } else {
      // Look up the admin user id for created_by
      let createdBy: string | null = null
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
          if (adminUser) createdBy = adminUser.id
        }
      } catch {
        // Non-blocking — proceed without created_by
      }

      const { data: newBatch, error: batchError } = await supabase
        .from('batches')
        .insert({
          reference: data.batch_reference,
          intake_date: data.batch_intake_date ?? new Date().toISOString().split('T')[0],
          supplier: data.batch_supplier ?? '',
          quantity_received: data.batch_quantity_received ?? 1,
          notes: data.batch_notes ?? null,
          created_by: createdBy,
        })
        .select('id')
        .single()

      if (batchError || !newBatch) {
        console.error('[POST /api/inventory] Failed to create batch:', batchError?.message)
        return NextResponse.json({ error: 'Failed to create batch' }, { status: 500 })
      }

      batch_id = newBatch.id
    }
  }

  // Insert the device row
  const { data: device, error: deviceError } = await supabase
    .from('devices')
    .insert({
      model: data.model,
      storage_capacity: data.storage_capacity,
      series: data.series,
      grade: data.grade,
      batch_id,
      quantity_available: data.quantity_available,
      quantity_reserved: 0,
      price_ngn: data.price_ngn,
      image_urls: data.image_urls,
      video_url: data.video_url ?? null,
      status: data.status,
    })
    .select()
    .single()

  if (deviceError || !device) {
    console.error('[POST /api/inventory] Failed to insert device:', deviceError?.message)
    return NextResponse.json({ error: 'Failed to create device' }, { status: 500 })
  }

  // Write audit log (best-effort, non-blocking)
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
      admin_id: adminId,
      action_type: 'create',
      resource_type: 'device',
      resource_id: device.id,
      before_value: null,
      after_value: device,
      ip_address: ip,
    })
  } catch {
    // Non-blocking — audit failure must not affect the response
  }

  return NextResponse.json(device, { status: 201 })
}
