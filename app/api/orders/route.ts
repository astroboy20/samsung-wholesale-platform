import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createServerClient, createAnonServerClient } from '@/lib/supabase/server'
import { requirePermission } from '@/lib/admin-auth'

/**
 * GET  /api/orders  — Paginated list of orders with lead + line data.
 * POST /api/orders  — Manually create an order for a lead.
 *
 * Requirements: 8.1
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

export type OrderStatus = (typeof ORDER_STATUSES)[number]

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// ---------------------------------------------------------------------------
// Reference generator — ORD-{YYYYMMDD}-{random4hex}
// ---------------------------------------------------------------------------

function generateOrderReference(): string {
  const now = new Date()
  const y = now.getUTCFullYear()
  const m = String(now.getUTCMonth() + 1).padStart(2, '0')
  const d = String(now.getUTCDate()).padStart(2, '0')
  const random = Math.floor(Math.random() * 0xffff)
    .toString(16)
    .padStart(4, '0')
  return `ORD-${y}${m}${d}-${random}`
}

// ---------------------------------------------------------------------------
// Zod schemas
// ---------------------------------------------------------------------------

const getQuerySchema = z.object({
  status: z.enum(ORDER_STATUSES).optional(),
  search: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
})

const orderLineInputSchema = z.object({
  device_id: z.string().uuid('device_id must be a valid UUID'),
  quantity: z.number().int().min(1, 'quantity must be at least 1'),
  unit_price_ngn: z.number().int().min(0, 'unit_price_ngn must be >= 0'),
})

const postBodySchema = z.object({
  lead_id: z.string().uuid('lead_id must be a valid UUID'),
  order_lines: z
    .array(orderLineInputSchema)
    .min(1, 'order_lines must have at least 1 item'),
  quotation_id: z.string().uuid().optional(),
})

// ---------------------------------------------------------------------------
// GET /api/orders
// ---------------------------------------------------------------------------

export async function GET(request: NextRequest) {
  const denied = await requirePermission('orders:read')(request)
  if (denied) return denied

  const { searchParams } = request.nextUrl
  const rawParams = {
    status: searchParams.get('status') ?? undefined,
    search: searchParams.get('search') ?? undefined,
    page: searchParams.get('page') ?? undefined,
    limit: searchParams.get('limit') ?? undefined,
  }

  const parsed = getQuerySchema.safeParse(rawParams)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', fields: parsed.error.flatten().fieldErrors },
      { status: 422 }
    )
  }

  const { status, search, page, limit } = parsed.data
  const offset = (page - 1) * limit

  const supabase = createServerClient()

  let query = supabase
    .from('orders')
    .select(
      `*,
      lead:leads(id, full_name, business_name, email),
      order_lines(id, device_id, quantity, unit_price_ngn, line_total_ngn)`,
      { count: 'exact' }
    )

  if (status) {
    query = query.eq('status', status)
  }

  if (search) {
    // Search by reference or lead's full_name/business_name via related lead
    query = query.or(`reference.ilike.%${search}%`)
  }

  query = query
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1)

  const { data: orders, error, count } = await query

  if (error) {
    console.error('[GET /api/orders] Supabase error:', error.message)
    return NextResponse.json({ error: 'Failed to fetch orders' }, { status: 500 })
  }

  // If a search term is supplied, filter client-side by buyer name as well
  // (Supabase .or() doesn't easily traverse joined table columns without views)
  let results = orders ?? []
  if (search && search.trim()) {
    const lc = search.toLowerCase()
    results = results.filter((o) => {
      const lead = o.lead as { full_name?: string; business_name?: string } | null
      return (
        (o.reference as string)?.toLowerCase().includes(lc) ||
        lead?.full_name?.toLowerCase().includes(lc) ||
        lead?.business_name?.toLowerCase().includes(lc)
      )
    })
  }

  return NextResponse.json({
    orders: results,
    total: count ?? 0,
    page,
    limit,
  })
}

// ---------------------------------------------------------------------------
// POST /api/orders
// ---------------------------------------------------------------------------

export async function POST(request: NextRequest) {
  const denied = await requirePermission('orders:write')(request)
  if (denied) return denied

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const parsed = postBodySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', fields: parsed.error.flatten().fieldErrors },
      { status: 422 }
    )
  }

  const { lead_id, order_lines, quotation_id } = parsed.data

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

  // Verify lead exists
  const { data: lead, error: leadError } = await supabase
    .from('leads')
    .select('id')
    .eq('id', lead_id)
    .single()

  if (leadError || !lead) {
    return NextResponse.json({ error: 'Lead not found' }, { status: 404 })
  }

  // Compute order total
  const orderTotalNgn = order_lines.reduce(
    (sum, line) => sum + line.quantity * line.unit_price_ngn,
    0
  )

  // Generate unique reference
  const reference = generateOrderReference()

  // Insert order
  const { data: order, error: orderInsertError } = await supabase
    .from('orders')
    .insert({
      reference,
      lead_id,
      quotation_id: quotation_id ?? null,
      status: 'Pending Payment',
      order_total_ngn: orderTotalNgn,
    })
    .select('*')
    .single()

  if (orderInsertError || !order) {
    console.error('[POST /api/orders] Order insert error:', orderInsertError?.message)
    return NextResponse.json({ error: 'Failed to create order' }, { status: 500 })
  }

  // Insert order lines
  const linesPayload = order_lines.map((line) => ({
    order_id: order.id,
    device_id: line.device_id,
    quantity: line.quantity,
    unit_price_ngn: line.unit_price_ngn,
    line_total_ngn: line.quantity * line.unit_price_ngn,
  }))

  const { data: insertedLines, error: linesInsertError } = await supabase
    .from('order_lines')
    .insert(linesPayload)
    .select('*')

  if (linesInsertError) {
    console.error('[POST /api/orders] Lines insert error:', linesInsertError.message)
    // Best-effort rollback
    await supabase.from('orders').delete().eq('id', order.id)
    return NextResponse.json({ error: 'Failed to create order lines' }, { status: 500 })
  }

  // Write audit log (best-effort)
  try {
    const ip =
      request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
      request.headers.get('x-real-ip') ??
      null

    await supabase.from('audit_logs').insert({
      admin_id: adminId,
      action_type: 'create',
      resource_type: 'order',
      resource_id: order.id,
      before_value: null,
      after_value: {
        reference,
        lead_id,
        status: 'Pending Payment',
        order_total_ngn: orderTotalNgn,
        line_count: order_lines.length,
      },
      ip_address: ip,
    })
  } catch {
    // Non-blocking
  }

  return NextResponse.json(
    { ...order, order_lines: insertedLines ?? [] },
    { status: 201 }
  )
}
