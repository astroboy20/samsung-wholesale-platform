/**
 * workflow-run-cleanup — Supabase Edge Function
 *
 * Scheduled function (weekly at 03:00 UTC on Sundays) that deletes
 * workflow_runs rows beyond the 500 most recent per workflow.
 *
 * Schedule: '0 3 * * 0' (03:00 UTC every Sunday)
 *
 * This function duplicates/replaces the trim_workflow_runs trigger
 * (defined in 004_triggers.sql) as a scheduled cleanup job, providing
 * centralized observability and error handling in the workflow registry.
 *
 * Steps:
 *  1. Guard against emergency stop.
 *  2. Upsert the `workflow-run-cleanup` workflow registry row.
 *  3. Open a workflow_run with status = 'Running', trigger_source = 'scheduled'.
 *  4. For each workflow in the workflows table:
 *     - DELETE workflow_runs rows beyond the 500 most recent (ordered by started_at DESC).
 *  5. Close the workflow_run as 'Completed' (or 'Failed' on error).
 *     Update workflows.last_run_at and last_run_duration_ms.
 *  6. Return { ok: true, deletedCount, durationMs }.
 *
 * Requirements: 13.6
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface WorkflowRow {
  id: string
  name: string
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
  // 2. Upsert workflow registry row (INSERT OR IGNORE on name conflict)
  // -------------------------------------------------------------------------
  await supabase
    .from('workflows')
    .insert({
      name: 'workflow-run-cleanup',
      trigger_type: 'scheduled',
      category: 'automation',
      cron_expression: '0 3 * * 0',
      status: 'Active',
      is_paused: false,
    })
    .onConflict('name')
    .ignore()

  // Fetch the workflow id
  const { data: workflowRow } = await supabase
    .from('workflows')
    .select('id')
    .eq('name', 'workflow-run-cleanup')
    .single()

  const workflowId: string | undefined = workflowRow?.id

  // -------------------------------------------------------------------------
  // 3. Open a workflow_runs row with status = 'Running'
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
    // 4. For each workflow, delete runs beyond the 500 most recent
    // -----------------------------------------------------------------------
    const { data: allWorkflows, error: fetchError } = await supabase
      .from('workflows')
      .select('id, name')

    if (fetchError) {
      throw new Error(`Failed to fetch workflows: ${fetchError.message}`)
    }

    const workflows: WorkflowRow[] = allWorkflows ?? []
    let totalDeletedCount = 0

    for (const workflow of workflows) {
      // Fetch IDs of runs to delete (those beyond the 500 most recent)
      const { data: runsToDelete, error: selectError } = await supabase
        .from('workflow_runs')
        .select('id')
        .eq('workflow_id', workflow.id)
        .order('started_at', { ascending: false })
        .range(500, 10000) // Fetch rows from offset 500 to a reasonable upper limit

      if (selectError) {
        console.warn(
          `Failed to select runs for workflow ${workflow.name}: ${selectError.message}`
        )
        continue
      }

      const idsToDelete = (runsToDelete ?? []).map((r) => r.id)

      if (idsToDelete.length === 0) {
        continue
      }

      // Delete the identified runs
      const { error: deleteError } = await supabase
        .from('workflow_runs')
        .delete()
        .in('id', idsToDelete)

      if (deleteError) {
        console.warn(
          `Failed to delete runs for workflow ${workflow.name}: ${deleteError.message}`
        )
        continue
      }

      totalDeletedCount += idsToDelete.length
    }

    // -----------------------------------------------------------------------
    // 5. Close the workflow_run as 'Completed'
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
    // 6. Return success
    // -----------------------------------------------------------------------
    return new Response(
      JSON.stringify({ ok: true, deletedCount: totalDeletedCount, durationMs }),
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
