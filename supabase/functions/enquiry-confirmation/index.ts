/**
 * enquiry-confirmation — Supabase Edge Function
 *
 * Event-driven function that dequeues from two pgmq queues and sends
 * confirmation emails via the Resend API:
 *
 *  - `enquiry-confirmation` — populated on enquiries INSERT by /api/enquiries
 *  - `contact-confirmation`  — populated on contact form submit by /api/contact
 *
 * Steps:
 *  1. Guard against emergency stop.
 *  2. Upsert the `enquiry-confirmation` workflow registry row.
 *  3. Open a workflow_run with status = 'Running', trigger_source = 'event'.
 *  4. Read sender settings from the `settings` table.
 *  5. Poll `enquiry-confirmation` queue (qty: 10) and send emails.
 *  6. Poll `contact-confirmation` queue (qty: 10) and send emails.
 *  7. Close the workflow_run as 'Completed' (or 'Failed' on error).
 *  8. Return { ok: true, processedCount, durationMs }.
 *
 * Requirements: 3.4, 5.3
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface DeviceLine {
  model: string
  storage: string
  quantity: number
  grade_preference: string
}

interface EnquiryConfirmationMessage {
  enquiry_id: string
  reference: string
  email: string
  full_name: string
  device_lines: DeviceLine[]
}

interface ContactConfirmationMessage {
  submission_id: string
  email: string
  full_name: string
  enquiry_type: string
}

interface PgmqMessage<T> {
  msg_id: number
  message: T
}

// ---------------------------------------------------------------------------
// Email HTML builders
// ---------------------------------------------------------------------------

function buildEnquiryConfirmationHtml(
  fullName: string,
  reference: string,
  deviceLines: DeviceLine[],
  senderName: string,
): string {
  const deviceRows = deviceLines
    .map(
      (line) => `
        <tr>
          <td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;">${escapeHtml(line.model)}</td>
          <td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;">${escapeHtml(line.storage)}</td>
          <td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;text-align:center;">${line.quantity}</td>
          <td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;">${escapeHtml(line.grade_preference)}</td>
        </tr>`,
    )
    .join('')

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Wholesale Enquiry Confirmation</title>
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
                Thank you for your wholesale enquiry. We've received your request and our team will
                review it shortly.
              </p>

              <!-- Reference badge -->
              <table cellpadding="0" cellspacing="0" style="margin-bottom:28px;">
                <tr>
                  <td style="background:#f0f9ff;border:1px solid #bae6fd;border-radius:6px;padding:14px 20px;">
                    <p style="margin:0;font-size:12px;color:#0369a1;text-transform:uppercase;letter-spacing:.05em;">Enquiry Reference</p>
                    <p style="margin:4px 0 0;font-size:22px;font-weight:700;color:#0c4a6e;letter-spacing:.03em;">${escapeHtml(reference)}</p>
                  </td>
                </tr>
              </table>

              <p style="margin:0 0 12px;font-size:15px;font-weight:600;color:#111827;">Requested devices:</p>

              <!-- Device table -->
              <table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e5e7eb;border-radius:6px;overflow:hidden;margin-bottom:28px;">
                <thead>
                  <tr style="background:#f3f4f6;">
                    <th style="padding:10px 12px;text-align:left;font-size:12px;color:#6b7280;font-weight:600;text-transform:uppercase;letter-spacing:.04em;">Model</th>
                    <th style="padding:10px 12px;text-align:left;font-size:12px;color:#6b7280;font-weight:600;text-transform:uppercase;letter-spacing:.04em;">Storage</th>
                    <th style="padding:10px 12px;text-align:center;font-size:12px;color:#6b7280;font-weight:600;text-transform:uppercase;letter-spacing:.04em;">Qty</th>
                    <th style="padding:10px 12px;text-align:left;font-size:12px;color:#6b7280;font-weight:600;text-transform:uppercase;letter-spacing:.04em;">Grade</th>
                  </tr>
                </thead>
                <tbody>
                  ${deviceRows}
                </tbody>
              </table>

              <p style="margin:0 0 32px;font-size:15px;line-height:1.6;color:#374151;">
                Our team will review your enquiry and be in touch within <strong>1 business day</strong>.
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
                You received this email because you submitted a wholesale enquiry on our platform.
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

function buildContactConfirmationHtml(
  fullName: string,
  enquiryType: string,
  senderName: string,
): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Message Received</title>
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
              <p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#374151;">
                Thanks for getting in touch. We've received your
                <strong>${escapeHtml(enquiryType)}</strong> message and one of our team members
                will get back to you as soon as possible.
              </p>
              <p style="margin:0 0 32px;font-size:15px;line-height:1.6;color:#374151;">
                Our team will respond within <strong>1–2 business days</strong>.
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
                You received this email because you submitted a contact form on our platform.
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

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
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
      name: 'enquiry-confirmation',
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
    .eq('name', 'enquiry-confirmation')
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
    // 5. Process enquiry-confirmation queue
    // -----------------------------------------------------------------------
    const { data: enquiryMessages } = await supabase.rpc('pgmq_read', {
      queue_name: 'enquiry-confirmation',
      vt: 30,
      qty: 10,
    }) as { data: PgmqMessage<EnquiryConfirmationMessage>[] | null }

    for (const msg of enquiryMessages ?? []) {
      const payload = msg.message

      try {
        await sendEmail({
          resendApiKey,
          from: fromAddress,
          to: payload.email,
          subject: `Your Wholesale Enquiry – ${payload.reference}`,
          html: buildEnquiryConfirmationHtml(
            payload.full_name,
            payload.reference,
            payload.device_lines ?? [],
            senderName,
          ),
        })
        processedCount++
      } catch (emailErr) {
        const msg_ = emailErr instanceof Error ? emailErr.message : String(emailErr)
        console.error(
          `[enquiry-confirmation] Failed to send enquiry email for ${payload.reference}:`,
          msg_,
        )
        failedCount++
        // Non-fatal: fall through to delete so we don't retry infinitely
      }

      // Always ack the message regardless of email send outcome
      await supabase.rpc('pgmq_delete', {
        queue_name: 'enquiry-confirmation',
        msg_id: msg.msg_id,
      })
    }

    // -----------------------------------------------------------------------
    // 6. Process contact-confirmation queue
    // -----------------------------------------------------------------------
    const { data: contactMessages } = await supabase.rpc('pgmq_read', {
      queue_name: 'contact-confirmation',
      vt: 30,
      qty: 10,
    }) as { data: PgmqMessage<ContactConfirmationMessage>[] | null }

    for (const msg of contactMessages ?? []) {
      const payload = msg.message

      try {
        await sendEmail({
          resendApiKey,
          from: fromAddress,
          to: payload.email,
          subject: `We've received your message – ${senderName}`,
          html: buildContactConfirmationHtml(
            payload.full_name,
            payload.enquiry_type,
            senderName,
          ),
        })
        processedCount++
      } catch (emailErr) {
        const msg_ = emailErr instanceof Error ? emailErr.message : String(emailErr)
        console.error(
          `[enquiry-confirmation] Failed to send contact email for submission ${payload.submission_id}:`,
          msg_,
        )
        failedCount++
        // Non-fatal: fall through to delete
      }

      // Always ack the message
      await supabase.rpc('pgmq_delete', {
        queue_name: 'contact-confirmation',
        msg_id: msg.msg_id,
      })
    }

    // -----------------------------------------------------------------------
    // 7. Close the workflow_run as 'Completed'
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
    // 8. Return success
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
