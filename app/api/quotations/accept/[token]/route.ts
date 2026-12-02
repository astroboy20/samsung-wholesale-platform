import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'

/**
 * POST /api/quotations/accept/[token]
 *
 * Public endpoint — no admin auth required. The buyer accepts a quotation via
 * a unique secure token link. The token itself acts as authentication.
 *
 * On success:
 *   1. Marks the quotation Accepted
 *   2. Creates an order with status 'Pending Payment'
 *   3. Copies quotation_lines into order_lines
 *   4. Converts the lead
 *   5. Stops any active follow-up sequences for the lead
 *
 * Returns HTTP 201 with { order_reference, quotation_id, lead_id }
 *
 * Requirements: 7.7, 6.6
 */

// ---------------------------------------------------------------------------
// Order reference generator — ORD-{YYYYMMDD}-{random4hex}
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
// Route context
// ---------------------------------------------------------------------------

interface RouteContext {
  params: Promise<{ token: string }>
}

// ---------------------------------------------------------------------------
// POST handler
// ---------------------------------------------------------------------------

export async function POST(_request: NextRequest, context: RouteContext) {
  const { token } = await context.params

  if (!token) {
    return NextResponse.json({ error: 'Token is required' }, { status: 400 })
  }

  const supabase = createServerClient()

  // ------------------------------------------------------------------
  // 1. Look up the quotation by accept_token
  // ------------------------------------------------------------------
  const { data: quotation, error: fetchError } = await supabase
    .from('quotations')
    .select('*')
    .eq('accept_token', token)
    .single()

  if (fetchError || !quotation) {
    return NextResponse.json({ error: 'Quotation not found' }, { status: 404 })
  }

  // ------------------------------------------------------------------
  // 2. Verify the quotation is in an acceptable state
  // ------------------------------------------------------------------
  const status = quotation.status as string

  if (status === 'Expired') {
    return NextResponse.json(
      { error: 'This quotation has expired' },
      { status: 422 }
    )
  }

  if (status === 'Cancelled' || status === 'Accepted') {
    return NextResponse.json(
      { error: `This quotation has already been ${status.toLowerCase()}` },
      { status: 422 }
    )
  }

  const now = new Date().toISOString()

  // ------------------------------------------------------------------
  // 3. Update quotation: status = Accepted, accepted_at = now()
  // ------------------------------------------------------------------
  const { error: quotationUpdateError } = await supabase
    .from('quotations')
    .update({
      status: 'Accepted',
      accepted_at: now,
      updated_at: now,
    })
    .eq('id', quotation.id)

  if (quotationUpdateError) {
    console.error(
      '[POST /api/quotations/accept/[token]] Quotation update error:',
      quotationUpdateError.message
    )
    return NextResponse.json({ error: 'Failed to accept quotation' }, { status: 500 })
  }

  // ------------------------------------------------------------------
  // 4. Generate order reference and insert into orders
  // ------------------------------------------------------------------
  const orderReference = generateOrderReference()

  const { data: order, error: orderInsertError } = await supabase
    .from('orders')
    .insert({
      reference: orderReference,
      quotation_id: quotation.id,
      lead_id: quotation.lead_id,
      status: 'Pending Payment',
      order_total_ngn: quotation.total_ngn,
    })
    .select('id')
    .single()

  if (orderInsertError || !order) {
    console.error(
      '[POST /api/quotations/accept/[token]] Order insert error:',
      orderInsertError?.message
    )
    return NextResponse.json({ error: 'Failed to create order' }, { status: 500 })
  }

  // ------------------------------------------------------------------
  // 5. Fetch quotation_lines for this quotation
  // ------------------------------------------------------------------
  const { data: quotationLines, error: linesError } = await supabase
    .from('quotation_lines')
    .select('device_id, quantity, unit_price_ngn, line_total_ngn')
    .eq('quotation_id', quotation.id)

  if (linesError) {
    console.error(
      '[POST /api/quotations/accept/[token]] Quotation lines fetch error:',
      linesError.message
    )
    return NextResponse.json({ error: 'Failed to fetch quotation lines' }, { status: 500 })
  }

  // ------------------------------------------------------------------
  // 6. Insert order_lines — one row per quotation line
  // ------------------------------------------------------------------
  if (quotationLines && quotationLines.length > 0) {
    const orderLinesPayload = quotationLines.map((line) => ({
      order_id: order.id,
      device_id: line.device_id,
      quantity: line.quantity,
      unit_price_ngn: line.unit_price_ngn,
      line_total_ngn: line.line_total_ngn,
    }))

    const { error: orderLinesInsertError } = await supabase
      .from('order_lines')
      .insert(orderLinesPayload)

    if (orderLinesInsertError) {
      console.error(
        '[POST /api/quotations/accept/[token]] Order lines insert error:',
        orderLinesInsertError.message
      )
      return NextResponse.json({ error: 'Failed to create order lines' }, { status: 500 })
    }
  }

  // ------------------------------------------------------------------
  // 7. Convert the lead: set leads.status = 'Converted'
  // ------------------------------------------------------------------
  const { error: leadUpdateError } = await supabase
    .from('leads')
    .update({ status: 'Converted', updated_at: now })
    .eq('id', quotation.lead_id)

  if (leadUpdateError) {
    // Log but do not fail — the order was already created successfully
    console.warn(
      '[POST /api/quotations/accept/[token]] Lead conversion warning (non-fatal):',
      leadUpdateError.message
    )
  }

  // ------------------------------------------------------------------
  // 8. Stop active follow-up sequences for this lead
  // ------------------------------------------------------------------
  const { error: sequenceUpdateError } = await supabase
    .from('follow_up_sequences')
    .update({ status: 'Stopped' })
    .eq('lead_id', quotation.lead_id)
    .eq('status', 'Pending')

  if (sequenceUpdateError) {
    // Log but do not fail — the core transaction succeeded
    console.warn(
      '[POST /api/quotations/accept/[token]] Follow-up sequences update warning (non-fatal):',
      sequenceUpdateError.message
    )
  }

  // ------------------------------------------------------------------
  // 9. Return success
  // ------------------------------------------------------------------
  return NextResponse.json(
    {
      order_reference: orderReference,
      quotation_id: quotation.id,
      lead_id: quotation.lead_id,
    },
    { status: 201 }
  )
}
