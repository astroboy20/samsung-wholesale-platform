/**
 * stock-sync — Supabase Edge Function
 *
 * Runs on a schedule (every minute in dev, configurable in prod) to
 * synchronise device stock statuses with their `quantity_available` values.
 *
 * Schedule: '* * * * *' (every minute — tighten in production)
 *
 * Steps:
 *  1. Guard against emergency stop.
 *  2. Upsert the `stock-sync` workflow registry row.
 *  3. Open a workflow_run with status = 'Running'.
 *  4. Fetch the `low_stock_threshold` setting (default 10).
 *  5. Fetch all non-archived devices and compute new statuses.
 *  6. Batch-update only devices whose status has changed.
 *  7. Broadcast a `stock_updated` Realtime event on `public-catalogue`.
 *  8. Fire-and-forget Next.js ISR revalidation for /wholesale-stock.
 *  9. Close the workflow_run as 'Completed' (or 'Failed' on error).
 * 10. Return { ok: true, updatedCount, durationMs }.
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface DeviceRow {
  id: string
  model: string
  quantity_available: number
  status: string
}

type DeviceStatus = 'Active' | 'Low Stock' | 'Out of Stock'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function computeStatus(quantityAvailable: number, threshold: number): DeviceStatus {
  if (quantityAvailable === 0) return 'Out of Stock'
  if (quantityAvailable <= threshold) return 'Low Stock'
  return 'Active'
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
      { status: 500, headers: { 'Content-Type': 'application/json' } }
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
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    )
  }

  // -------------------------------------------------------------------------
  // 2. Upsert workflow registry row (INSERT OR IGNORE)
  // -------------------------------------------------------------------------
  await supabase
    .from('workflows')
    .insert({
      name: 'stock-sync',
      trigger_type: 'scheduled',
      category: 'inventory',
      cron_expression: '* * * * *',
      status: 'Active',
      is_paused: false,
    })
    .onConflict('name')
    .ignore()

  // Fetch the workflow id
  const { data: workflowRow } = await supabase
    .from('workflows')
    .select('id')
    .eq('name', 'stock-sync')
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
    // 4. Fetch low_stock_threshold setting
    // -----------------------------------------------------------------------
    const { data: thresholdRow } = await supabase
      .from('settings')
      .select('value_int')
      .eq('key', 'low_stock_threshold')
      .single()

    const threshold: number = thresholdRow?.value_int ?? 10

    // -----------------------------------------------------------------------
    // 5. Fetch all non-archived devices
    // -----------------------------------------------------------------------
    const { data: devices, error: fetchError } = await supabase
      .from('devices')
      .select('id, model, quantity_available, status')
      .neq('status', 'Archived')

    if (fetchError) {
      throw new Error(`Failed to fetch devices: ${fetchError.message}`)
    }

    const allDevices: DeviceRow[] = devices ?? []

    // -----------------------------------------------------------------------
    // 6. Compute new statuses and collect devices that actually changed
    // -----------------------------------------------------------------------
    const updates = allDevices
      .map((d) => ({
        id: d.id,
        model: d.model,
        currentStatus: d.status,
        newStatus: computeStatus(d.quantity_available, threshold),
      }))
      .filter((u) => u.newStatus !== u.currentStatus)

    // Batch-update each changed device individually (Supabase JS client
    // does not support multi-row upserts with per-row CASE expressions)
    for (const update of updates) {
      await supabase
        .from('devices')
        .update({
          status: update.newStatus,
          updated_at: new Date().toISOString(),
        })
        .eq('id', update.id)
    }

    // -----------------------------------------------------------------------
    // 7. Broadcast Realtime event on the public-catalogue channel
    // -----------------------------------------------------------------------
    const channel = supabase.channel('public-catalogue')
    await channel.send({
      type: 'broadcast',
      event: 'stock_updated',
      payload: {
        updatedCount: updates.length,
        timestamp: new Date().toISOString(),
      },
    })
    await supabase.removeChannel(channel)

    // -----------------------------------------------------------------------
    // 8. Fire-and-forget ISR revalidation for /wholesale-stock
    // -----------------------------------------------------------------------
    const appUrl = Deno.env.get('NEXT_PUBLIC_APP_URL')
    const revalidationSecret = Deno.env.get('NEXT_REVALIDATION_SECRET')

    if (appUrl && revalidationSecret) {
      const baseUrl = appUrl.startsWith('http') ? appUrl : `https://${appUrl}`
      fetch(`${baseUrl}/api/revalidate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-revalidation-secret': revalidationSecret,
        },
        body: JSON.stringify({ paths: ['/wholesale-stock'] }),
      }).catch(() => {
        // fire-and-forget — ignore errors
      })
    }

    // -----------------------------------------------------------------------
    // 9. Close the workflow_run as 'Completed'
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
    // 10. Return success
    // -----------------------------------------------------------------------
    return new Response(
      JSON.stringify({ ok: true, updatedCount: updates.length, durationMs }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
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
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    )
  }
})
