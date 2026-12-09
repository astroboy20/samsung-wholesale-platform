/**
 * dispatch-emailer — Supabase Edge Function
 *
 * Event-driven function that dequeues from the `dispatch-confirmation` pgmq
 * queue and sends dispatch confirmation emails via the Resend API.
 *
 * Steps:
 *  1. Guard against emergency stop.
 *  2. Upsert the `dispatch-emailer` workflow registry row.
 *  3. Open a workflow_run with status = 'Running', trigger_source = 'event'.
 *  4. Read sender settings from the `settings` table.
 *  5. Poll `dispatch-confirmation` queue (qty: 10) and send emails.
 *  6. Close the workflow_run as 'Completed' (or 'Failed' on error).
 *  7. Return { ok: true, processedCount, failedCount, durationMs }.
 *
 * Requirements: 8.4
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface DispatchMessage {
  order_id: string
  tracking_reference: string | null
  carrier: string | null
}

interface PgmqMessage<T> {
  msg_id: number
  message: T
}

interface OrderLine {
  quantity: number
  unit_price_ngn: number
  line_total_ngn: number
  devices: {
    model: string
    storage_capacity: string
    grade: string
  }
}

interface OrderData {
  id: string
  reference: string
  order_total_ngn: number
  status: string
  created_at: string
  leads: {
    full_name: string
    email: string
    business_name: string
  }
  order_lines: OrderLine[]
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function formatNgn(amount: number): string {
  return amount.toLocaleString('en-NG')
}

// ---------------------------------------------------------------------------
// Email HTML builder
// ---------------------------------------------------------------------------

function buildDispatchConfirmationHtml(
  order: OrderData,
  trackingReference: string | null,
  carrier: string | null,
  senderName: string,
): string {
  const { leads, order_lines, reference, order_total_ngn } = order
  const fullName = leads.full_name
  const businessName = leads.business_name

  const orderRows = order_lines
    .map(
      (line) => `
        <tr>
          <td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;">${escapeHtml(line.devices.model)}</td>
          <td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;">${escapeHtml(line.devices.storage_capacity)}</td>
          <td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;">${escapeHtml(line.devices.grade)}</td>
          <td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;text-align:center;">${line.quantity}</td>
          <td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;text-align:right;">NGN ${formatNgn(line.unit_price_ngn)}</td>
          <td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;text-align:right;">NGN ${formatNgn(line.line_total_ngn)}</td>
        </tr>`,
    )
    .join('')

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Your Order Has Been Dispatched</title>
</head>
<body style="margin:0;padding:0;background:#f9fafb;font-family:Arial,Helvetica,sans-serif;color:#111827;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f9fafb;padding:40px 0;">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:8px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,.08);">

          <!-- Header -->
          <tr>
            <td style="background:#1e3a5f;padding:28px 32px;">
              <p style="margin:0;font-size:20px;font-weight:700;color:#ffffff;">${escapeHtml(senderName)}</p>
              <p style="margin:4px 0 0;font-size:13px;color:#93c5fd;">Wholesale Platform</p>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="padding:32px;">
              <p style="margin:0 0 16px;font-size:16px;">Hi ${escapeHtml(fullName)},</p>
              <p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#374151;">
                Great news! Your wholesale order from ${escapeHtml(businessName)} has been dispatched and is on its way.
              </p>

              <!-- Order Reference badge -->
              <table cellpadding="0" cellspacing="0" style="margin-bottom:28px;">
                <tr>
                  <td style="background:#f0f9ff;border:1px solid #bae6fd;border-radius:6px;padding:14px 20px;">
                    <p style="margin:0;font-size:12px;color:#0369a1;text-transform:uppercase;letter-spacing:.05em;">Order Reference</p>
                    <p style="margin:4px 0 0;font-size:22px;font-weight:700;color:#0c4a6e;letter-spacing:.03em;">${escapeHtml(reference)}</p>
                  </td>
                </tr>
              </table>

              <!-- Tracking details -->
              <p style="margin:0 0 12px;font-size:15px;font-weight:600;color:#111827;">Tracking Details:</p>
              <table cellpadding="0" cellspacing="0" style="margin-bottom:28px;width:100%;border:1px solid #e5e7eb;border-radius:6px;">
                <tr>
                  <td style="padding:12px 16px;border-bottom:1px solid #e5e7eb;font-size:14px;color:#374151;">
                    <strong>Tracking Reference:</strong> ${escapeHtml(trackingReference ?? 'Not provided')}
                  </td>
                </tr>
                <tr>
                  <td style="padding:12px 16px;font-size:14px;color:#374151;">
                    <strong>Carrier:</strong> ${escapeHtml(carrier ?? 'Not specified')}
                  </td>
                </tr>
              </table>

              <p style="margin:0 0 12px;font-size:15px;font-weight:600;color:#111827;">Order Summary:</p>

              <!-- Order summary table -->
              <table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e5e7eb;border-radius:6px;overflow:hidden;margin-bottom:16px;">
                <thead>
                  <tr style="background:#f3f4f6;">
                    <th style="padding:10px 12px;text-align:left;font-size:12px;color:#6b7280;font-weight:600;text-transform:uppercase;letter-spacing:.04em;">Model</th>
                    <th style="padding:10px 12px;text-align:left;font-size:12px;color:#6b7280;font-weight:600;text-transform:uppercase;letter-spacing:.04em;">Storage</th>
                    <th style="padding:10px 12px;text-align:left;font-size:12px;color:#6b7280;font-weight:600;text-transform:uppercase;letter-spacing:.04em;">Grade</th>
                    <th style="padding:10px 12px;text-align:center;font-size:12px;color:#6b7280;font-weight:600;text-transform:uppercase;letter-spacing:.04em;">Qty</th>
                    <th style="padding:10px 12px;text-align:right;font-size:12px;color:#6b7280;font-weight:600;text-transform:uppercase;letter-spacing:.04em;">Unit Price</th>
                    <th style="padding:10px 12px;text-align:right;font-size:12px;color:#6b7280;font-weight:600;text-transform:uppercase;letter-spacing:.04em;">Line Total</th>
                  </tr>
                </thead>
                <tbody>
                  ${orderRows}
                </tbody>
              </table>

              <!-- Grand total -->
              <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:28px;">
                <tr>
                  <td style="padding:12px 16px;text-align:right;font-size:16px;font-weight:700;color:#111827;">
                    Order Total: NGN ${formatNgn(order_total_ngn)}
                  </td>
                </tr>
              </table>

              <p style="margin:0 0 32px;font-size:15px;line-height:1.6;color:#374151;">
                For questions about your order, reply to this email or visit
                <a href="https://boadel.com" style="color:#1e3a5f;text-decoration:none;">boadel.com</a>.
              </p>

              <hr style="border:none;border-top:1px solid #e5e7eb;margin:0 0 24px;" />

              <p style="margin:0;font-size:14px;color:#6b7280;line-height:1.6;">
                ${escapeHtml(senderName)}<br />
                Wholesale Mobile Devices<br />
                <a href="https://boadel.com" style="color:#1e3a5f;text-decoration:none;">boadel.com</a>
              </p>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background:#f3f4f6;padding:16px 32px;text-align:center;">
              <p style="margin:0;font-size:12px;color:#9ca3af;">
                You received this email because your wholesale order has been dispatched.
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`
}

// ---------------------------------------------------------------------------
// Resend helper
// ---------------------------------------------------------------------------

async function sendEmail(opts: {
  resendApiKey: string
  from: string
  to: string
  subject: string
  html: string
}): Promise<void> {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${opts.resendApiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: opts.from,
      to: [opts.to],
      subject: opts.subject,
      html: opts.html,
    }),
  })

  if (!response.ok) {
    const body = await response.text()
    throw new Error(`Resend API error ${response.status}: ${body}`)
  }
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

Deno.serve(async (_req: Request): Promise<Response> => {
  const startedAt = new Date()

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const resendApiKey = Deno.env.get('RESEND_API_KEY')

  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(
      JSON.stringify({ ok: false, error: 'Missing Supabase environment variables' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } },
    )
  }

  if (!resendApiKey) {
    return new Response(
      JSON.stringify({ ok: false, error: 'Missing RESEND_API_KEY environment variable' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } },
    )
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  // -------------------------------------------------------------------------
  // 1. Guard against emergency stop
  // -------------------------------------------------------------------------
  const { data: emergencyRow } = await supabase
    .from('settings')
    .select('value_bool')
    .eq('key', 'emergency_stop_active')
    .single()

  if (emergencyRow?.value_bool === true) {
    return new Response(
      JSON.stringify({ ok: false, reason: 'emergency_stop' }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    )
  }

  // -------------------------------------------------------------------------
  // 2. Upsert workflow registry row
  // -------------------------------------------------------------------------
  await supabase
    .from('workflows')
    .insert({
      name: 'dispatch-emailer',
      trigger_type: 'event',
      category: 'communications',
      cron_expression: null,
      status: 'Active',
      is_paused: false,
    })
    .onConflict('name')
    .ignore()

  const { data: workflowRow } = await supabase
    .from('workflows')
    .select('id')
    .eq('name', 'dispatch-emailer')
    .single()

  const workflowId: string | undefined = workflowRow?.id

  // -------------------------------------------------------------------------
  // 3. Open a workflow_run row with status = 'Running'
  // -------------------------------------------------------------------------
  let runId: string | undefined

  if (workflowId) {
    const { data: runRow } = await supabase
      .from('workflow_runs')
      .insert({
        workflow_id: workflowId,
        status: 'Running',
        trigger_source: 'event',
        started_at: startedAt.toISOString(),
      })
      .select('id')
      .single()

    runId = runRow?.id
  }

  // -------------------------------------------------------------------------
  // Core logic
  // -------------------------------------------------------------------------
  try {
    // -----------------------------------------------------------------------
    // 4. Read sender settings (with fallbacks)
    // -----------------------------------------------------------------------
    const { data: senderNameRow } = await supabase
      .from('settings')
      .select('value_text')
      .eq('key', 'email_sender_name')
      .single()

    const { data: senderAddressRow } = await supabase
      .from('settings')
      .select('value_text')
      .eq('key', 'email_sender_address')
      .single()

    const senderName: string = senderNameRow?.value_text ?? 'Boadel Mobile Wholesale'
    const senderAddress: string = senderAddressRow?.value_text ?? 'hello@boadel.com'
    const fromAddress = `${senderName} <${senderAddress}>`

    let processedCount = 0
    let failedCount = 0

    // -----------------------------------------------------------------------
    // 5. Process dispatch-confirmation queue
    // -----------------------------------------------------------------------
    const { data: messages } = await supabase.rpc('pgmq_read', {
      queue_name: 'dispatch-confirmation',
      vt: 30,
      qty: 10,
    }) as { data: PgmqMessage<DispatchMessage>[] | null }

    for (const msg of messages ?? []) {
      const payload = msg.message

      try {
        // Fetch the order with its lead and order lines (with device details)
        const { data: order } = await supabase
          .from('orders')
          .select(`
            id, reference, order_total_ngn, status, created_at,
            leads!inner(full_name, email, business_name),
            order_lines(
              quantity, unit_price_ngn, line_total_ngn,
              devices!inner(model, storage_capacity, grade)
            )
          `)
          .eq('id', payload.order_id)
          .single() as { data: OrderData | null }

        if (!order) {
          console.error(
            `[dispatch-emailer] Order not found for order_id: ${payload.order_id}`,
          )
          failedCount++
        } else {
          await sendEmail({
            resendApiKey,
            from: fromAddress,
            to: order.leads.email,
            subject: `Your Order Has Been Dispatched – ${order.reference}`,
            html: buildDispatchConfirmationHtml(
              order,
              payload.tracking_reference,
              payload.carrier,
              senderName,
            ),
          })
          processedCount++
        }
      } catch (emailErr) {
        const errMsg = emailErr instanceof Error ? emailErr.message : String(emailErr)
        console.error(
          `[dispatch-emailer] Failed to send dispatch email for order_id ${payload.order_id}:`,
          errMsg,
        )
        failedCount++
        // Non-fatal: fall through to ack so we don't retry infinitely
      }

      // Always ack the message regardless of email send outcome
      await supabase.rpc('pgmq_delete', {
        queue_name: 'dispatch-confirmation',
        msg_id: msg.msg_id,
      })
    }

    // -----------------------------------------------------------------------
    // 6. Close the workflow_run as 'Completed'
    // -----------------------------------------------------------------------
    const completedAt = new Date()
    const durationMs = completedAt.getTime() - startedAt.getTime()

    if (runId) {
      await supabase
        .from('workflow_runs')
        .update({
          status: 'Completed',
          completed_at: completedAt.toISOString(),
          duration_ms: durationMs,
        })
        .eq('id', runId)
    }

    if (workflowId) {
      await supabase
        .from('workflows')
        .update({
          last_run_at: completedAt.toISOString(),
          last_run_duration_ms: durationMs,
        })
        .eq('id', workflowId)
    }

    // -----------------------------------------------------------------------
    // 7. Return success
    // -----------------------------------------------------------------------
    return new Response(
      JSON.stringify({ ok: true, processedCount, failedCount, durationMs }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    )
  } catch (err: unknown) {
    // -----------------------------------------------------------------------
    // Error handler: close run as 'Failed'
    // -----------------------------------------------------------------------
    const errorMessage = err instanceof Error ? err.message : String(err)
    const errorStack = err instanceof Error ? (err.stack ?? null) : null
    const failedAt = new Date()
    const durationMs = failedAt.getTime() - startedAt.getTime()

    if (runId) {
      await supabase
        .from('workflow_runs')
        .update({
          status: 'Failed',
          completed_at: failedAt.toISOString(),
          duration_ms: durationMs,
          error_message: errorMessage,
          error_stack: errorStack,
        })
        .eq('id', runId)
        .catch(() => {
          // best-effort
        })
    }

    if (workflowId) {
      await supabase
        .from('workflows')
        .update({
          last_run_at: failedAt.toISOString(),
          last_run_duration_ms: durationMs,
        })
        .eq('id', workflowId)
        .catch(() => {
          // best-effort
        })
    }

    return new Response(
      JSON.stringify({ ok: false, error: errorMessage }),
      { status: 500, headers: { 'Content-Type': 'application/json' } },
    )
  }
})
