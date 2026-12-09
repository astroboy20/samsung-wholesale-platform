/**
 * follow-up-emailer — Supabase Edge Function
 *
 * Scheduled function (daily at 08:00 UTC) that processes due follow-up
 * sequences for leads in the 'Nurturing' status and sends step emails
 * via the Resend API.
 *
 * Schedule: '0 8 * * *' (08:00 UTC daily)
 *
 * Steps:
 *  1. Guard against emergency stop.
 *  2. Upsert the `follow-up-emailer` workflow registry row.
 *  3. Open a workflow_run with status = 'Running', trigger_source = 'scheduled'.
 *  4. Read sender settings from the `settings` table.
 *  5. Query due follow_up_sequences joined with leads (status=Pending, next_send_at<=now, lead=Nurturing).
 *  6. For each sequence: build email, send via Resend, update step or mark Completed.
 *  7. Close the workflow_run as 'Completed' (or 'Failed' on error).
 *  8. Return { ok: true, processedCount, skippedCount, durationMs }.
 *
 * Requirements: 6.5
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface FollowUpSequenceRow {
  id: string
  lead_id: string
  sequence_name: string
  step_number: number
  status: string
  next_send_at: string | null
  completed_at: string | null
}

interface LeadInfo {
  full_name: string
  email: string
  business_name: string
  status: string
}

interface SequenceWithLead extends FollowUpSequenceRow {
  leads: LeadInfo
}

// ---------------------------------------------------------------------------
// HTML helpers
// ---------------------------------------------------------------------------

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function buildFollowUpHtml(
  stepNumber: number,
  fullName: string,
  businessName: string,
  senderName: string,
): string {
  let subject: string
  let bodyParagraph: string

  if (stepNumber === 1) {
    subject = 'Following up on your wholesale enquiry'
    bodyParagraph = `We wanted to follow up on your recent wholesale enquiry for <strong>${escapeHtml(businessName)}</strong>. Our team has reviewed your request and we have excellent stock available that could be a great fit for your needs. We'd love the opportunity to discuss pricing and availability with you.`
  } else if (stepNumber === 2) {
    subject = "We'd love to help you with Samsung devices"
    bodyParagraph = `We noticed we haven't heard back from you yet and we genuinely want to help <strong>${escapeHtml(businessName)}</strong> source the Samsung devices you need. We carry a wide range of models at competitive wholesale prices and can accommodate bulk orders with fast turnaround times.`
  } else {
    subject = 'Final follow-up from Boadel Mobile Wholesale'
    bodyParagraph = `This is our final follow-up regarding your wholesale enquiry. We understand you may be busy, so we just wanted to make sure you have everything you need from us. If you're ready to move forward or have any questions, our team is here to help <strong>${escapeHtml(businessName)}</strong> get the best Samsung devices at wholesale prices.`
  }

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(subject)}</title>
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
                ${bodyParagraph}
              </p>
              <p style="margin:0 0 32px;font-size:15px;line-height:1.6;color:#374151;">
                Simply reply to this email or visit our platform to get in touch with our wholesale team.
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
                If you no longer wish to receive these emails, please contact us.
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
// Step scheduling helper
// ---------------------------------------------------------------------------

function getNextSendAt(currentStep: number): string {
  const now = new Date()
  // After step 1 → next in 3 days; after step 2 → next in 5 days
  const daysToAdd = currentStep === 1 ? 3 : 5
  now.setDate(now.getDate() + daysToAdd)
  return now.toISOString()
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
      name: 'follow-up-emailer',
      trigger_type: 'scheduled',
      category: 'crm',
      cron_expression: '0 8 * * *',
      status: 'Active',
      is_paused: false,
    })
    .onConflict('name')
    .ignore()

  const { data: workflowRow } = await supabase
    .from('workflows')
    .select('id')
    .eq('name', 'follow-up-emailer')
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
        trigger_source: 'scheduled',
        started_at: startedAt.toISOString(),
      })
      .select('id')
      .single()

    runId = runRow?.id
  }

  // -------------------------------------------------------------------------
  // Core logic — wrapped in try/catch for error handling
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

    // -----------------------------------------------------------------------
    // 5. Query due sequences joined with leads
    // -----------------------------------------------------------------------
    const { data: sequences, error: queryError } = await supabase
      .from('follow_up_sequences')
      .select('*, leads!inner(full_name, email, business_name, status)')
      .eq('status', 'Pending')
      .lte('next_send_at', new Date().toISOString())
      .eq('leads.status', 'Nurturing')
      .limit(50) as { data: SequenceWithLead[] | null; error: unknown }

    if (queryError) {
      throw new Error(
        `Failed to query follow_up_sequences: ${(queryError as { message: string }).message}`,
      )
    }

    let processedCount = 0
    let skippedCount = 0

    // -----------------------------------------------------------------------
    // 6. Process each sequence
    // -----------------------------------------------------------------------
    for (const sequence of sequences ?? []) {
      try {
        const lead = sequence.leads
        const stepNumber = sequence.step_number

        // 6a. Build the email subject based on step number
        let emailSubject: string
        if (stepNumber === 1) {
          emailSubject = 'Following up on your wholesale enquiry'
        } else if (stepNumber === 2) {
          emailSubject = "We'd love to help you with Samsung devices"
        } else {
          emailSubject = 'Final follow-up from Boadel Mobile Wholesale'
        }

        // 6b. Send via Resend
        await sendEmail({
          resendApiKey,
          from: fromAddress,
          to: lead.email,
          subject: emailSubject,
          html: buildFollowUpHtml(stepNumber, lead.full_name, lead.business_name, senderName),
        })

        // 6c & 6d. Determine next step and update the sequence
        if (stepNumber >= 3) {
          // Mark as Completed
          await supabase
            .from('follow_up_sequences')
            .update({
              status: 'Completed',
              completed_at: new Date().toISOString(),
            })
            .eq('id', sequence.id)
        } else {
          // Advance to next step
          await supabase
            .from('follow_up_sequences')
            .update({
              step_number: stepNumber + 1,
              next_send_at: getNextSendAt(stepNumber),
            })
            .eq('id', sequence.id)
        }

        processedCount++
      } catch (seqErr) {
        // Per-sequence error handling — never throw globally
        const errMsg = seqErr instanceof Error ? seqErr.message : String(seqErr)
        console.error(
          `[follow-up-emailer] Error processing sequence ${sequence.id} (lead ${sequence.lead_id}):`,
          errMsg,
        )
        skippedCount++
      }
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
      JSON.stringify({ ok: true, processedCount, skippedCount, durationMs }),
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
