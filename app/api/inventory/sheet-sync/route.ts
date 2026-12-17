import 'server-only'

import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { runSheetInventorySync } from '@/lib/inventory/sheet-sync'

/**
 * POST /api/inventory/sheet-sync
 *
 * Runs one full Google Sheet ↔ devices reconciliation pass. Protected by a
 * shared secret in the `x-sheet-sync-secret` header so it can be called from
 * an external cron scheduler (pg_cron, Vercel Cron, or any third-party
 * scheduler) or manually from the admin MCP tool.
 *
 * Cron schedule: every 15 minutes (see migration 019 for the cron expression)
 *
 * Flow (mirrors the content-jobs weekly endpoint):
 *   1. Verify shared secret.
 *   2. Guard against emergency stop.
 *   3. Upsert the `sheet-stock-sync` workflow row; open a Running run.
 *   4. Run the reconciliation; write status/results back to workflow_runs.
 */

const WORKFLOW_NAME = 'sheet-stock-sync'
const WORKFLOW_CRON = '*/15 * * * *'

async function upsertWorkflow(supabase: ReturnType<typeof createServerClient>): Promise<string> {
  const { data: existing } = await supabase
    .from('workflows')
    .select('id')
    .eq('name', WORKFLOW_NAME)
    .single()

  if (existing?.id) return existing.id

  const { data: inserted, error } = await supabase
    .from('workflows')
    .insert({
      name: WORKFLOW_NAME,
      trigger_type: 'scheduled',
      category: 'inventory',
      cron_expression: WORKFLOW_CRON,
      status: 'Active',
      is_paused: false,
    })
    .select('id')
    .single()

  if (error || !inserted) {
    // A concurrent request may have inserted the row — retry the fetch
    const { data: retried } = await supabase
      .from('workflows')
      .select('id')
      .eq('name', WORKFLOW_NAME)
      .single()

    if (!retried?.id) {
      throw new Error(`Failed to upsert ${WORKFLOW_NAME} workflow: ${error?.message ?? 'unknown'}`)
    }
    return retried.id
  }

  return inserted.id
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  // ------------------------------------------------------------------
  // 1. Verify shared secret
  // ------------------------------------------------------------------
  const secret = request.headers.get('x-sheet-sync-secret')
  const expectedSecret = process.env.SHEET_SYNC_SECRET

  if (!expectedSecret) {
    console.error('[POST /api/inventory/sheet-sync] SHEET_SYNC_SECRET env var is not set.')
    return NextResponse.json({ ok: false, error: 'Server misconfiguration' }, { status: 500 })
  }

  if (!secret || secret !== expectedSecret) {
    return NextResponse.json({ ok: false, error: 'Unauthorised' }, { status: 401 })
  }

  const supabase = createServerClient()
  const startedAt = new Date()

  // ------------------------------------------------------------------
  // 2. Guard against emergency stop
  // ------------------------------------------------------------------
  const { data: emergencyRow } = await supabase
    .from('settings')
    .select('value_bool')
    .eq('key', 'emergency_stop_active')
    .single()

  if (emergencyRow?.value_bool === true) {
    return NextResponse.json({ ok: false, reason: 'emergency_stop' }, { status: 200 })
  }

  // ------------------------------------------------------------------
  // 3. Open a workflow run
  // ------------------------------------------------------------------
  let workflowId: string
  let runId: string

  try {
    workflowId = await upsertWorkflow(supabase)

    const { data: runRow, error: runInsertError } = await supabase
      .from('workflow_runs')
      .insert({
        workflow_id: workflowId,
        status: 'Running',
        trigger_source: 'scheduled',
        started_at: startedAt.toISOString(),
      })
      .select('id')
      .single()

    if (runInsertError || !runRow) {
      throw new Error(`Failed to insert workflow run: ${runInsertError?.message ?? 'unknown'}`)
    }

    runId = runRow.id
  } catch (setupErr) {
    const message = setupErr instanceof Error ? setupErr.message : String(setupErr)
    console.error('[POST /api/inventory/sheet-sync] Setup error:', message)
    return NextResponse.json({ ok: false, error: message }, { status: 500 })
  }

  // ------------------------------------------------------------------
  // 4. Run the reconciliation
  // ------------------------------------------------------------------
  let summary: Awaited<ReturnType<typeof runSheetInventorySync>> | null = null
  let runStatus: 'Completed' | 'Failed' = 'Completed'
  let errorMessage: string | null = null

  try {
    summary = await runSheetInventorySync(null)

    if (summary.errors.length > 0 || summary.conflicts.length > 0) {
      errorMessage = [
        ...summary.errors.map((e) => `row ${e.row}: ${e.reason}`),
        ...summary.conflicts.map((c) => `row ${c.row}: ${c.reason}`),
      ]
        .slice(0, 20)
        .join(' | ')
    }
  } catch (err) {
    runStatus = 'Failed'
    errorMessage = err instanceof Error ? err.message : String(err)
    console.error('[POST /api/inventory/sheet-sync] Reconciliation threw:', errorMessage)
  }

  const completedAt = new Date()
  const durationMs = completedAt.getTime() - startedAt.getTime()

  try {
    await supabase
      .from('workflow_runs')
      .update({
        status: runStatus,
        error_message: errorMessage,
        duration_ms: durationMs,
        completed_at: completedAt.toISOString(),
      })
      .eq('id', runId)

    await supabase
      .from('workflows')
      .update({
        last_run_at: completedAt.toISOString(),
        last_run_duration_ms: durationMs,
      })
      .eq('id', workflowId)
  } catch (logErr) {
    console.warn(
      '[POST /api/inventory/sheet-sync] Failed to update workflow run log:',
      logErr instanceof Error ? logErr.message : logErr
    )
  }

  if (runStatus === 'Failed') {
    return NextResponse.json({ ok: false, error: errorMessage }, { status: 500 })
  }

  return NextResponse.json({ ok: true, summary }, { status: 200 })
}
