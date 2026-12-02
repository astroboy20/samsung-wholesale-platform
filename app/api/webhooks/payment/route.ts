import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import crypto from 'crypto'
import { createServerClient } from '@/lib/supabase/server'

/**
 * POST /api/webhooks/payment
 *
 * Public endpoint (no admin auth). The HMAC-SHA256 signature acts as
 * authentication. Records an inbound payment and reserves inventory.
 *
 * Requirements: 8.6
 */

// ---------------------------------------------------------------------------
// Zod schema
// ---------------------------------------------------------------------------

const payloadSchema = z.object({
  order_reference: z.string().min(1),
  amount_ngn: z.number().positive(),
  provider_reference: z.string().optional(),
})

// ---------------------------------------------------------------------------
// POST handler
// ---------------------------------------------------------------------------

export async function POST(request: NextRequest) {
  // Read raw body for HMAC verification
  let rawBody: string
  try {
    rawBody = await request.text()
  } catch {
    return NextResponse.json({ error: 'Failed to read request body' }, { status: 400 })
  }

  // Extract signature from header (prefer x-webhook-signature, fallback to x-signature)
  const signature =
    request.headers.get('x-webhook-signature') ??
    request.headers.get('x-signature') ??
    ''

  const supabase = createServerClient()

  // Fetch payment webhook secret from settings
  const { data: settingRow } = await supabase
    .from('settings')
    .select('value_text')
    .eq('key', 'payment_webhook_secret')
    .single()

  const secret: string | null = settingRow?.value_text ?? null

  if (!secret) {
    return NextResponse.json({ error: 'Webhook not configured' }, { status: 503 })
  }

  // Verify HMAC-SHA256 signature using timing-safe comparison
  const hmac = crypto.createHmac('sha256', secret).update(rawBody).digest('hex')

  let isValid = false
  try {
    isValid = crypto.timingSafeEqual(Buffer.from(hmac), Buffer.from(signature))
  } catch {
    // Buffers of different length throw — treat as invalid
    isValid = false
  }

  if (!isValid) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
  }

  // Parse and validate the JSON body
  let parsedJson: unknown
  try {
    parsedJson = JSON.parse(rawBody)
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const parsed = payloadSchema.safeParse(parsedJson)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', fields: parsed.error.flatten().fieldErrors },
      { status: 422 }
    )
  }

  const { order_reference, amount_ngn, provider_reference } = parsed.data

  // Look up the order by reference
  const { data: order, error: orderFetchError } = await supabase
    .from('orders')
    .select('*')
    .eq('reference', order_reference)
    .single()

  if (orderFetchError || !order) {
    return NextResponse.json({ error: 'Order not found' }, { status: 404 })
  }

  // Idempotency check — already paid
  if (order.status === 'Paid') {
    return NextResponse.json({ message: 'Already processed' }, { status: 200 })
  }

  const now = new Date().toISOString()

  // Insert payment record
  const { error: paymentInsertError } = await supabase.from('payments').insert({
    order_id: order.id,
    amount_ngn,
    method: 'webhook',
    provider_reference: provider_reference ?? null,
    recorded_by_type: 'webhook',
    paid_at: now,
  })

  if (paymentInsertError) {
    console.error('[POST /api/webhooks/payment] Payment insert error:', paymentInsertError.message)
    return NextResponse.json({ error: 'Failed to record payment' }, { status: 500 })
  }

  // Update order status to Paid
  const { error: orderUpdateError } = await supabase
    .from('orders')
    .update({ status: 'Paid', updated_at: now })
    .eq('id', order.id)

  if (orderUpdateError) {
    console.error('[POST /api/webhooks/payment] Order update error:', orderUpdateError.message)
    return NextResponse.json({ error: 'Failed to update order status' }, { status: 500 })
  }

  // Fetch and reserve inventory for each order line
  const { data: orderLines } = await supabase
    .from('order_lines')
    .select('id, device_id, quantity')
    .eq('order_id', order.id)

  for (const line of orderLines ?? []) {
    const { data: device } = await supabase
      .from('devices')
      .select('id, quantity_available, quantity_reserved')
      .eq('id', line.device_id)
      .single()

    if (device) {
      await supabase
        .from('devices')
        .update({
          quantity_available: Math.max(0, device.quantity_available - line.quantity),
          quantity_reserved: device.quantity_reserved + line.quantity,
          updated_at: now,
        })
        .eq('id', line.device_id)
    }

    // Insert stock movement — reserve
    await supabase.from('stock_movements').insert({
      device_id: line.device_id,
      movement_type: 'reserve',
      quantity_delta: -line.quantity,
      reference_id: order.id,
      reference_type: 'order',
    })
  }

  return NextResponse.json({ received: true, order_id: order.id }, { status: 200 })
}
