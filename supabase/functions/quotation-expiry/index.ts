/**
 * quotation-expiry — Supabase Edge Function
 *
 * Scheduled function (daily at 07:30 UTC) that finds all quotations whose
 * validity period has elapsed and marks them as Expired, then broadcasts a
 * single Realtime notification to the admin-notifications channel.
 *
 * Schedule: '30 7 * * *' (07:30 UTC daily)
 *
 * Steps:
 *  1. Guard against emergency stop.
 *  2. Upsert the `quotation-expiry` workflow registry row.
 *  3. Open a workflow_run with status = 'Running', trigger_source = 'scheduled'.
 *  4. Query quotations WHERE validity_expires_at < now() AND status NOT IN
 *     ('Expired', 'Accepted', 'Cancelled').
 *  5. For each matching quotation: UPDATE status = 'Expired', updated_at = now().
 *  6. If expiredCount > 0, broadcast ONE `quotation_expired` event on the
 *     `admin-notifications` Realtime channel with the expired IDs and count.
 *  7. Close the workflow_run as 'Completed' (or 'Failed' on error).
 *  8. Return { ok: true, expiredCount, durationMs }.
 *
 * Requirements: 7.6
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface QuotationRow {
  id: string
  reference: string
  lead_id: string
  status: string
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

Deno.serve(async (_req: Request): Promise<Response> => {
  const startedAt = new Date()

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')

  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(
      JSON.stringify({ ok: false, error: 'Missing Supabase environment variables' }),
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
  // 2. Upsert workflow registry row (INSERT OR IGNORE)
  // -------------------------------------------------------------------------
  await supabase
    .from('workflows')
    .insert({
      name: 'quotation-expiry',
      trigger_type: 'scheduled',
      category: 'quotations',
      cron_expression: '30 7 * * *',
      status: 'Active',
      is_paused: false,
    })
    .onConflict('name')
    .ignore()

  // Fetch the workflow id
  const { data: workflowRow } = await supabase
    .from('workflows')
    .select('id')
    .eq('name', 'quotation-expiry')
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
    // 4. Query expired quotations
    // -----------------------------------------------------------------------
    const { data: quotations, error: queryError } = await supabase
      .from('quotations')
      .select('id, reference, lead_id, status')
      .lt('validity_expires_at', new Date().toISOString())
      .not('status', 'in', '("Expired","Accepted","Cancelled")') as {
        data: QuotationRow[] | null
        error: unknown
      }

    if (queryError) {
      throw new Error(
        `Failed to query quotations: ${(queryError as { message: string }).message}`,
      )
    }

    const expiredQuotations: QuotationRow[] = quotations ?? []

    // -----------------------------------------------------------------------
    // 5. Update each matching quotation to Expired
    // -----------------------------------------------------------------------
    for (const quotation of expiredQuotations) {
      await supabase
        .from('quotations')
        .update({
          status: 'Expired',
          updated_at: new Date().toISOString(),
        })
        .eq('id', quotation.id)
    }

    const expiredCount = expiredQuotations.length
    const quotationIds = expiredQuotations.map((q) => q.id)

    // -----------------------------------------------------------------------
    // 6. Broadcast ONE Realtime event if any quotations were expired
    // -----------------------------------------------------------------------
    if (expiredCount > 0) {
      const channel = supabase.channel('admin-notifications')
      await channel.send({
        type: 'broadcast',
        event: 'quotation_expired',
        payload: {
          expiredCount,
          quotationIds,
          timestamp: new Date().toISOString(),
        },
      })
      await supabase.removeChannel(channel)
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
      JSON.stringify({ ok: true, expiredCount, durationMs }),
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
