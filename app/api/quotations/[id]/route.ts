import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createServerClient, createAnonServerClient } from '@/lib/supabase/server'
import { requirePermission } from '@/lib/admin-auth'

/**
 * GET  /api/quotations/[id]
 * PATCH /api/quotations/[id]
 *
 * GET  — Returns the full quotation with lines, version history count, and lead details.
 * PATCH — Two operations:
 *   1. Edit lines   (body: { device_lines: Array<{ device_id, quantity }> })
 *   2. Send action  (body: { action: 'send' })
 *
 * Requirements: 7.3, 7.4
 */

// ---------------------------------------------------------------------------
// UUID regex
// ---------------------------------------------------------------------------
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// ---------------------------------------------------------------------------
// Statuses that block modification
// ---------------------------------------------------------------------------
const LOCKED_STATUSES = ['Accepted', 'Expired', 'Cancelled'] as const

// ---------------------------------------------------------------------------
// Zod schemas
// ---------------------------------------------------------------------------

const deviceLineInputSchema = z.object({
  device_id: z.string().uuid('device_id must be a valid UUID'),
  quantity: z.number().int().min(1, 'quantity must be at least 1'),
})

const sendBodySchema = z.object({ action: z.literal('send') })

const editLinesBodySchema = z.object({
  device_lines: z.array(deviceLineInputSchema).min(1, 'device_lines must not be empty'),
})

type SendBody = z.infer<typeof sendBodySchema>
type EditLinesBody = z.infer<typeof editLinesBodySchema>
type PatchBody = SendBody | EditLinesBody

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
// Tier discount calculation (mirrors POST logic)
// ---------------------------------------------------------------------------

function resolveDiscount(
  quantity: number,
  rule: PricingRule
): { appliedDiscountPct: number; matchedTier: TierConfig | null } {
  const tiers = rule.tier_config ?? []
  const applicableTiers = tiers.filter((t) => quantity >= t.min_quantity)
  if (applicableTiers.length === 0) {
    return { appliedDiscountPct: rule.base_adjustment_pct, matchedTier: null }
  }
  const bestTier = applicableTiers.reduce((best, t) =>
    t.min_quantity > best.min_quantity ? t : best
  )
  return {
    appliedDiscountPct: bestTier.discount_pct + rule.base_adjustment_pct,
    matchedTier: bestTier,
  }
}

// ---------------------------------------------------------------------------
// Route context
// ---------------------------------------------------------------------------

interface RouteContext {
  params: Promise<{ id: string }>
}

// ---------------------------------------------------------------------------
// GET /api/quotations/[id]
// ---------------------------------------------------------------------------

export async function GET(request: NextRequest, context: RouteContext) {
  const denied = await requirePermission('quotations:read')(request)
  if (denied) return denied

  const { id } = await context.params

  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: 'Invalid quotation ID' }, { status: 400 })
  }

  const supabase = createServerClient()

  // Fetch quotation + lines (with device join) + lead info
  const { data: quotation, error: quotationError } = await supabase
    .from('quotations')
    .select(
      `*,
      lines:quotation_lines(
        *,
        device:devices(id, model, storage_capacity, series, grade, price_ngn, quantity_available)
      ),
      lead:leads(id, full_name, business_name, email, phone, country, status)`
    )
    .eq('id', id)
    .single()

  if (quotationError || !quotation) {
    return NextResponse.json({ error: 'Quotation not found' }, { status: 404 })
  }

  // Fetch version history count
  const { count: versionCount } = await supabase
    .from('quotation_versions')
    .select('id', { count: 'exact', head: true })
    .eq('quotation_id', id)

  return NextResponse.json({
    ...quotation,
    version_history_count: versionCount ?? 0,
  })
}

// ---------------------------------------------------------------------------
// PATCH /api/quotations/[id]
// ---------------------------------------------------------------------------

export async function PATCH(request: NextRequest, context: RouteContext) {
  const denied = await requirePermission('quotations:write')(request)
  if (denied) return denied

  const { id } = await context.params

  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: 'Invalid quotation ID' }, { status: 400 })
  }

  // Parse body — two branches:
  //   { action: 'send' }                            → send flow
  //   { device_lines: [...] }                       → edit lines flow
  let rawBody: unknown
  try {
    rawBody = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  if (!rawBody || typeof rawBody !== 'object') {
    return NextResponse.json({ error: 'Request body must be a JSON object' }, { status: 400 })
  }

  const hasSendAction = 'action' in (rawBody as object)
  const hasDeviceLines = 'device_lines' in (rawBody as object)

  if (!hasSendAction && !hasDeviceLines) {
    return NextResponse.json(
      { error: 'Request body must contain either "action" or "device_lines"' },
      { status: 422 }
    )
  }

  let parsedBody: PatchBody

  if (hasSendAction) {
    const result = sendBodySchema.safeParse(rawBody)
    if (!result.success) {
      return NextResponse.json(
        { error: 'Validation failed', details: result.error.flatten().fieldErrors },
        { status: 422 }
      )
    }
    parsedBody = result.data
  } else {
    const result = editLinesBodySchema.safeParse(rawBody)
    if (!result.success) {
      return NextResponse.json(
        { error: 'Validation failed', details: result.error.flatten().fieldErrors },
        { status: 422 }
      )
    }
    parsedBody = result.data
  }

  const supabase = createServerClient()

  // Resolve admin user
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

  // Fetch the current quotation to validate status and current state
  const { data: quotation, error: fetchError } = await supabase
    .from('quotations')
    .select('*')
    .eq('id', id)
    .single()

  if (fetchError || !quotation) {
    return NextResponse.json({ error: 'Quotation not found' }, { status: 404 })
  }

  // Reject modifications on locked statuses
  if (LOCKED_STATUSES.includes(quotation.status as (typeof LOCKED_STATUSES)[number])) {
    return NextResponse.json(
      { error: `Cannot modify a quotation in ${quotation.status} status` },
      { status: 422 }
    )
  }

  const ip =
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    request.headers.get('x-real-ip') ??
    null

  // -------------------------------------------------------------------------
  // Branch A: action = 'send'
  // -------------------------------------------------------------------------
  if ('action' in parsedBody && parsedBody.action === 'send') {
    // Enforce approval gate
    const { data: settingRow } = await supabase
      .from('settings')
      .select('value_int')
      .eq('key', 'quotation_approval_limit_ngn')
      .single()

    const approvalLimit = settingRow?.value_int ?? 5_000_000

    if (quotation.total_ngn > approvalLimit && !quotation.approved_by) {
      return NextResponse.json(
        { error: 'Quotation requires approval before it can be sent' },
        { status: 422 }
      )
    }

    // Update status to Sent
    const { data: updated, error: updateError } = await supabase
      .from('quotations')
      .update({
        status: 'Sent',
        sent_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .select('*')
      .single()

    if (updateError || !updated) {
      console.error('[PATCH /api/quotations/[id]] Send update error:', updateError?.message)
      return NextResponse.json({ error: 'Failed to send quotation' }, { status: 500 })
    }

    // Audit log
    try {
      await supabase.from('audit_logs').insert({
        admin_id: adminId,
        action_type: 'update',
        resource_type: 'quotation',
        resource_id: id,
        before_value: { status: quotation.status },
        after_value: { status: 'Sent', sent_at: updated.sent_at },
        ip_address: ip,
      })
    } catch {
      // Non-blocking
    }

    return NextResponse.json(updated)
  }

  // -------------------------------------------------------------------------
  // Branch B: edit lines
  // -------------------------------------------------------------------------
  const deviceLines = (parsedBody as EditLinesBody).device_lines

  // Fetch all active pricing rules
  const { data: pricingRules, error: rulesError } = await supabase
    .from('pricing_rules')
    .select('id, tier_config, base_adjustment_pct, is_active')
    .eq('is_active', true)

  if (rulesError) {
    console.error('[PATCH /api/quotations/[id]] Pricing rules fetch error:', rulesError.message)
    return NextResponse.json({ error: 'Failed to fetch pricing rules' }, { status: 500 })
  }

  const activeRule: PricingRule | null =
    pricingRules && pricingRules.length > 0 ? (pricingRules[0] as PricingRule) : null

  // Fetch device details
  const deviceIds = deviceLines.map((l) => l.device_id)

  const { data: devices, error: devicesError } = await supabase
    .from('devices')
    .select('id, model, storage_capacity, series, grade, price_ngn')
    .in('id', deviceIds)

  if (devicesError) {
    console.error('[PATCH /api/quotations/[id]] Devices fetch error:', devicesError.message)
    return NextResponse.json({ error: 'Failed to fetch device details' }, { status: 500 })
  }

  const deviceMap = new Map<string, DeviceRow>(
    (devices ?? []).map((d) => [d.id, d as DeviceRow])
  )

  for (const line of deviceLines) {
    if (!deviceMap.has(line.device_id)) {
      return NextResponse.json(
        { error: `Device not found: ${line.device_id}` },
        { status: 404 }
      )
    }
  }

  // Compute new line totals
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

  // Fetch existing lines to build the snapshot before overwriting
  const { data: existingLines } = await supabase
    .from('quotation_lines')
    .select('*')
    .eq('quotation_id', id)

  // Insert a version snapshot of the CURRENT state before modifying
  const pricingSnapshot = (existingLines ?? []).map((line: Record<string, unknown>) => ({
    device_id: line.device_id,
    quantity: line.quantity,
    unit_price_ngn: line.unit_price_ngn,
    applied_discount_pct: line.applied_discount_pct,
    line_total_ngn: line.line_total_ngn,
    pricing_rule_id: line.pricing_rule_id,
  }))

  const nextVersion = (quotation.version ?? 1) + 1

  const { error: versionInsertError } = await supabase
    .from('quotation_versions')
    .insert({
      quotation_id: id,
      version: quotation.version ?? 1,
      pricing_snapshot: pricingSnapshot,
      total_ngn: quotation.total_ngn,
      saved_by: adminId,
    })

  if (versionInsertError) {
    // Non-fatal warning — log but do not block the update
    console.warn(
      '[PATCH /api/quotations/[id]] Version snapshot warning (non-fatal):',
      versionInsertError.message
    )
  }

  // Delete old lines
  const { error: deleteError } = await supabase
    .from('quotation_lines')
    .delete()
    .eq('quotation_id', id)

  if (deleteError) {
    console.error('[PATCH /api/quotations/[id]] Delete lines error:', deleteError.message)
    return NextResponse.json({ error: 'Failed to remove existing lines' }, { status: 500 })
  }

  // Insert new lines
  const newLinesPayload = computedLines.map((line) => ({
    quotation_id: id,
    device_id: line.device_id,
    quantity: line.quantity,
    unit_price_ngn: line.unit_price_ngn,
    applied_discount_pct: line.applied_discount_pct,
    line_total_ngn: line.line_total_ngn,
    pricing_rule_id: line.pricing_rule_id,
  }))

  const { data: insertedLines, error: insertError } = await supabase
    .from('quotation_lines')
    .insert(newLinesPayload)
    .select('*')

  if (insertError) {
    console.error('[PATCH /api/quotations/[id]] Insert lines error:', insertError.message)
    return NextResponse.json({ error: 'Failed to insert new lines' }, { status: 500 })
  }

  // Update quotation totals and version
  const { data: updatedQuotation, error: updateQuotationError } = await supabase
    .from('quotations')
    .update({
      total_ngn: totalNgn,
      version: nextVersion,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .select('*')
    .single()

  if (updateQuotationError || !updatedQuotation) {
    console.error('[PATCH /api/quotations/[id]] Quotation update error:', updateQuotationError?.message)
    return NextResponse.json({ error: 'Failed to update quotation' }, { status: 500 })
  }

  // Audit log
  try {
    await supabase.from('audit_logs').insert({
      admin_id: adminId,
      action_type: 'update',
      resource_type: 'quotation',
      resource_id: id,
      before_value: {
        total_ngn: quotation.total_ngn,
        version: quotation.version,
        line_count: (existingLines ?? []).length,
      },
      after_value: {
        total_ngn: totalNgn,
        version: nextVersion,
        line_count: computedLines.length,
      },
      ip_address: ip,
    })
  } catch {
    // Non-blocking
  }

  return NextResponse.json({
    ...updatedQuotation,
    lines: insertedLines ?? [],
  })
}
