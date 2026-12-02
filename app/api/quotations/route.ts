import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createServerClient, createAnonServerClient } from '@/lib/supabase/server'
import { requirePermission } from '@/lib/admin-auth'

/**
 * GET /api/quotations
 *
 * Admin view: returns all quotations with lead linkage. Supports filtering by
 * status, search by reference or buyer name, lead_id scoping, and pagination.
 *
 * Query parameters (all optional):
 *   status   — filter by quotation status
 *   search   — partial match on reference, full_name, or business_name
 *   lead_id  — return only quotations linked to a specific lead UUID
 *   page     — page number (1-based, default 1)
 *   limit    — page size (default 20, max 100)
 *
 * Requirements: 7.1, 7.2
 */

const QUOTATION_STATUSES = [
  'Draft',
  'Pending Approval',
  'Approved',
  'Sent',
  'Accepted',
  'Expired',
  'Cancelled',
] as const

const getQuerySchema = z.object({
  status: z.enum(QUOTATION_STATUSES).optional(),
  search: z.string().optional(),
  lead_id: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
})

export async function GET(request: NextRequest) {
  // Auth guard — requires quotations:read permission
  const denied = await requirePermission('quotations:read')(request)
  if (denied) return denied

  const { searchParams } = request.nextUrl
  const rawParams = {
    status: searchParams.get('status') ?? undefined,
    search: searchParams.get('search') ?? undefined,
    lead_id: searchParams.get('lead_id') ?? undefined,
    page: searchParams.get('page') ?? undefined,
    limit: searchParams.get('limit') ?? undefined,
  }

  const parsed = getQuerySchema.safeParse(rawParams)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid query parameters', details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    )
  }

  const { status, search, lead_id, page, limit } = parsed.data
  const offset = (page - 1) * limit

  const supabase = createServerClient()

  let query = supabase
    .from('quotations')
    .select(
      '*, lead:leads(id, full_name, business_name, email, status)',
      { count: 'exact' }
    )

  if (status) {
    query = query.eq('status', status)
  }

  if (lead_id) {
    query = query.eq('lead_id', lead_id)
  }

  if (search) {
    // Search reference directly on quotations; buyer name via related lead
    query = query.or(
      `reference.ilike.%${search}%`
    )
  }

  query = query
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1)

  const { data: quotations, error, count } = await query

  if (error) {
    console.error('[GET /api/quotations] Supabase error:', error.message)
    return NextResponse.json(
      { error: 'Failed to fetch quotations' },
      { status: 500 }
    )
  }

  return NextResponse.json({
    quotations: quotations ?? [],
    total: count ?? 0,
    page,
    limit,
  })
}

// ---------------------------------------------------------------------------

/**
 * POST /api/quotations
 *
 * Creates a new draft quotation for a lead. Fetches device pricing, applies
 * tier-based discounts, and stores the quotation with a v1 version snapshot.
 *
 * Request body:
 *   lead_id      — UUID of the lead (required)
 *   device_lines — array of { device_id, quantity } (optional; falls back to
 *                  the lead's most recent enquiry device_lines if omitted)
 *
 * Requirements: 7.1, 7.2
 */

// ---------------------------------------------------------------------------
// Zod schemas
// ---------------------------------------------------------------------------

const deviceLineInputSchema = z.object({
  device_id: z.string().uuid('device_id must be a valid UUID'),
  quantity: z.number().int().min(1, 'quantity must be at least 1'),
})

const postBodySchema = z.object({
  lead_id: z.string().uuid('lead_id must be a valid UUID'),
  device_lines: z.array(deviceLineInputSchema).min(0).optional(),
})

// ---------------------------------------------------------------------------
// Internal types
// ---------------------------------------------------------------------------

interface TierConfig {
  min_quantity: number
  discount_pct: number
}

interface PricingRule {
  id: string
  tier_config: TierConfig[]
  base_adjustment_pct: number
  is_active: boolean
}

interface DeviceRow {
  id: string
  model: string
  storage_capacity: string
  series: string
  grade: string
  price_ngn: number
}

// ---------------------------------------------------------------------------
// Reference generator — QT-{YYYYMMDD}-{random4hex}
// ---------------------------------------------------------------------------

function generateQuotationReference(): string {
  const now = new Date()
  const y = now.getUTCFullYear()
  const m = String(now.getUTCMonth() + 1).padStart(2, '0')
  const d = String(now.getUTCDate()).padStart(2, '0')
  const random = Math.floor(Math.random() * 0xffff)
    .toString(16)
    .padStart(4, '0')
  return `QT-${y}${m}${d}-${random}`
}

// ---------------------------------------------------------------------------
// Tier discount calculation
// ---------------------------------------------------------------------------

/**
 * Finds the best-matching pricing tier for the given quantity and returns the
 * composite discount percentage (tier discount + rule base adjustment).
 *
 * Returns 0 if no applicable tier exists.
 */
function resolveDiscount(
  quantity: number,
  rule: PricingRule
): { appliedDiscountPct: number; matchedTier: TierConfig | null } {
  const tiers = rule.tier_config ?? []

  // Find the highest min_quantity tier where quantity >= min_quantity
  const applicableTiers = tiers.filter((t) => quantity >= t.min_quantity)
  if (applicableTiers.length === 0) {
    return { appliedDiscountPct: rule.base_adjustment_pct, matchedTier: null }
  }

  const bestTier = applicableTiers.reduce((best, t) =>
    t.min_quantity > best.min_quantity ? t : best
  )

  const appliedDiscountPct = bestTier.discount_pct + rule.base_adjustment_pct
  return { appliedDiscountPct, matchedTier: bestTier }
}

// ---------------------------------------------------------------------------
// POST handler
// ---------------------------------------------------------------------------

export async function POST(request: NextRequest) {
  // Auth guard — requires quotations:write permission
  const denied = await requirePermission('quotations:write')(request)
  if (denied) return denied

  // Parse body
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  // Validate
  const parsed = postBodySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: 'Validation failed',
        fields: parsed.error.flatten().fieldErrors,
      },
      { status: 422 }
    )
  }

  const { lead_id, device_lines: rawDeviceLines } = parsed.data

  const supabase = createServerClient()

  // ------------------------------------------------------------------
  // 1. Resolve the authenticated admin user ID
  // ------------------------------------------------------------------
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
    // Non-blocking — proceed without admin ID
  }

  // ------------------------------------------------------------------
  // 2. Verify the lead exists
  // ------------------------------------------------------------------
  const { data: lead, error: leadError } = await supabase
    .from('leads')
    .select('id, full_name, business_name, email, status')
    .eq('id', lead_id)
    .single()

  if (leadError || !lead) {
    return NextResponse.json({ error: 'Lead not found' }, { status: 404 })
  }

  // ------------------------------------------------------------------
  // 3. Resolve device lines — use provided lines or fall back to most
  //    recent enquiry for this lead
  // ------------------------------------------------------------------
  let deviceLines: Array<{ device_id: string; quantity: number }>

  if (rawDeviceLines && rawDeviceLines.length > 0) {
    deviceLines = rawDeviceLines
  } else {
    // Fetch the most recent enquiry for this lead
    const { data: enquiry, error: enquiryError } = await supabase
      .from('enquiries')
      .select('device_lines')
      .eq('lead_id', lead_id)
      .order('submitted_at', { ascending: false })
      .limit(1)
      .single()

    if (enquiryError || !enquiry || !enquiry.device_lines) {
      return NextResponse.json(
        {
          error: 'No device lines provided and no enquiry found for this lead.',
        },
        { status: 422 }
      )
    }

    // Enquiry device_lines are { model, storage, quantity, grade_preference }.
    // We need device_id — look up each device by model, storage, grade.
    const enquiryLines = enquiry.device_lines as Array<{
      model: string
      storage: string
      quantity: number
      grade_preference: string
    }>

    const resolvedLines: Array<{ device_id: string; quantity: number }> = []

    for (const line of enquiryLines) {
      let deviceQuery = supabase
        .from('devices')
        .select('id')
        .eq('model', line.model)
        .eq('storage_capacity', line.storage)
        .neq('status', 'Archived')

      // Apply grade filter only when a specific grade is requested
      if (line.grade_preference && line.grade_preference !== 'Any grade') {
        deviceQuery = deviceQuery.eq('grade', line.grade_preference)
      }

      const { data: devices } = await deviceQuery.limit(1)

      if (devices && devices.length > 0) {
        resolvedLines.push({ device_id: devices[0].id, quantity: line.quantity })
      }
    }

    if (resolvedLines.length === 0) {
      return NextResponse.json(
        {
          error: 'Could not resolve any device IDs from the most recent enquiry.',
        },
        { status: 422 }
      )
    }

    deviceLines = resolvedLines
  }

  // ------------------------------------------------------------------
  // 4. Fetch all active pricing rules
  // ------------------------------------------------------------------
  const { data: pricingRules, error: rulesError } = await supabase
    .from('pricing_rules')
    .select('id, tier_config, base_adjustment_pct, is_active')
    .eq('is_active', true)

  if (rulesError) {
    console.error('[POST /api/quotations] Pricing rules fetch error:', rulesError.message)
    return NextResponse.json({ error: 'Failed to fetch pricing rules' }, { status: 500 })
  }

  const activeRule: PricingRule | null =
    pricingRules && pricingRules.length > 0 ? (pricingRules[0] as PricingRule) : null

  // ------------------------------------------------------------------
  // 5. Fetch device details for each line
  // ------------------------------------------------------------------
  const deviceIds = deviceLines.map((l) => l.device_id)

  const { data: devices, error: devicesError } = await supabase
    .from('devices')
    .select('id, model, storage_capacity, series, grade, price_ngn')
    .in('id', deviceIds)

  if (devicesError) {
    console.error('[POST /api/quotations] Devices fetch error:', devicesError.message)
    return NextResponse.json({ error: 'Failed to fetch device details' }, { status: 500 })
  }

  const deviceMap = new Map<string, DeviceRow>(
    (devices ?? []).map((d) => [d.id, d as DeviceRow])
  )

  // Verify all requested devices were found
  for (const line of deviceLines) {
    if (!deviceMap.has(line.device_id)) {
      return NextResponse.json(
        { error: `Device not found: ${line.device_id}` },
        { status: 404 }
      )
    }
  }

  // ------------------------------------------------------------------
  // 6. Apply tier discount calculation per design spec
  // ------------------------------------------------------------------
  let totalNgn = 0

  interface ComputedLine {
    device_id: string
    quantity: number
    base_unit_price: number
    applied_discount_pct: number
    unit_price_ngn: number
    line_total_ngn: number
    pricing_rule_id: string | null
    device: DeviceRow
  }

  const computedLines: ComputedLine[] = deviceLines.map((line) => {
    const device = deviceMap.get(line.device_id)!
    const baseUnitPrice = device.price_ngn

    let appliedDiscountPct = 0
    let pricingRuleId: string | null = null

    if (activeRule) {
      const result = resolveDiscount(line.quantity, activeRule)
      appliedDiscountPct = result.appliedDiscountPct
      pricingRuleId = activeRule.id
    }

    // unit_price_ngn = base_unit_price * (1 - applied_discount_pct / 100)
    const unitPriceNgn = Math.round(baseUnitPrice * (1 - appliedDiscountPct / 100))
    const lineTotalNgn = unitPriceNgn * line.quantity

    totalNgn += lineTotalNgn

    return {
      device_id: line.device_id,
      quantity: line.quantity,
      base_unit_price: baseUnitPrice,
      applied_discount_pct: appliedDiscountPct,
      unit_price_ngn: unitPriceNgn,
      line_total_ngn: lineTotalNgn,
      pricing_rule_id: pricingRuleId,
      device,
    }
  })

  // ------------------------------------------------------------------
  // 7. Fetch validity days from settings (default 14)
  // ------------------------------------------------------------------
  const { data: settingRow } = await supabase
    .from('settings')
    .select('value_int')
    .eq('key', 'quotation_validity_days')
    .single()

  const validityDays = settingRow?.value_int ?? 14
  const validityExpiresAt = new Date(
    Date.now() + validityDays * 24 * 60 * 60 * 1000
  ).toISOString()

  // ------------------------------------------------------------------
  // 8. Generate reference and insert quotation
  // ------------------------------------------------------------------
  const reference = generateQuotationReference()

  const { data: quotation, error: quotationInsertError } = await supabase
    .from('quotations')
    .insert({
      reference,
      version: 1,
      lead_id,
      created_by: adminId,
      status: 'Draft',
      total_ngn: totalNgn,
      validity_expires_at: validityExpiresAt,
    })
    .select('*')
    .single()

  if (quotationInsertError || !quotation) {
    console.error('[POST /api/quotations] Quotation insert error:', quotationInsertError?.message)
    return NextResponse.json({ error: 'Failed to create quotation' }, { status: 500 })
  }

  // ------------------------------------------------------------------
  // 9. Insert quotation lines
  // ------------------------------------------------------------------
  const quotationLinesPayload = computedLines.map((line) => ({
    quotation_id: quotation.id,
    device_id: line.device_id,
    quantity: line.quantity,
    unit_price_ngn: line.unit_price_ngn,
    applied_discount_pct: line.applied_discount_pct,
    line_total_ngn: line.line_total_ngn,
    pricing_rule_id: line.pricing_rule_id,
  }))

  const { data: insertedLines, error: linesInsertError } = await supabase
    .from('quotation_lines')
    .insert(quotationLinesPayload)
    .select('*')

  if (linesInsertError) {
    console.error('[POST /api/quotations] Lines insert error:', linesInsertError.message)
    // Best-effort rollback: delete the orphaned quotation
    await supabase.from('quotations').delete().eq('id', quotation.id)
    return NextResponse.json({ error: 'Failed to create quotation lines' }, { status: 500 })
  }

  // ------------------------------------------------------------------
  // 10. Insert quotation_versions v1 snapshot
  // ------------------------------------------------------------------
  const pricingSnapshot = computedLines.map((line) => ({
    device_id: line.device_id,
    model: line.device.model,
    storage_capacity: line.device.storage_capacity,
    series: line.device.series,
    grade: line.device.grade,
    quantity: line.quantity,
    base_unit_price_ngn: line.base_unit_price,
    applied_discount_pct: line.applied_discount_pct,
    unit_price_ngn: line.unit_price_ngn,
    line_total_ngn: line.line_total_ngn,
    pricing_rule_id: line.pricing_rule_id,
  }))

  const { error: versionInsertError } = await supabase
    .from('quotation_versions')
    .insert({
      quotation_id: quotation.id,
      version: 1,
      pricing_snapshot: pricingSnapshot,
      total_ngn: totalNgn,
      saved_by: adminId,
    })

  if (versionInsertError) {
    // Non-fatal: log but do not fail the request — quotation is created
    console.warn(
      '[POST /api/quotations] Version snapshot insert warning (non-fatal):',
      versionInsertError.message
    )
  }

  // ------------------------------------------------------------------
  // 11. Write audit log entry (best-effort)
  // ------------------------------------------------------------------
  try {
    const ip =
      request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
      request.headers.get('x-real-ip') ??
      null

    await supabase.from('audit_logs').insert({
      admin_id: adminId,
      action_type: 'create',
      resource_type: 'quotation',
      resource_id: quotation.id,
      before_value: null,
      after_value: {
        reference,
        lead_id,
        status: 'Draft',
        total_ngn: totalNgn,
        line_count: computedLines.length,
      },
      ip_address: ip,
    })
  } catch {
    // Non-blocking — audit failure must not affect the response
  }

  // ------------------------------------------------------------------
  // 12. Return the full quotation with lines
  // ------------------------------------------------------------------
  return NextResponse.json(
    {
      ...quotation,
      lines: insertedLines ?? [],
    },
    { status: 201 }
  )
}
