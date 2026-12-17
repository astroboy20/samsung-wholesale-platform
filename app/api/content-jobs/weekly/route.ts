import 'server-only'

import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { requirePermission } from '@/lib/admin-auth'
import { runWeeklyContentDiscovery } from '@/lib/content/discover-topics'

/**
 * POST /api/content-jobs/weekly
 *
 * Triggers the weekly content discovery pipeline. Accepts either:
 *   1. A shared secret in the `x-content-job-secret` header — used by the
 *      external cron scheduler (pg_cron, Vercel Cron, etc.), or
 *   2. A logged-in admin with the `content:write` permission — used by the
 *      Content Studio "Run discovery now" button, which cannot hold the
 *      secret because it calls from the browser.
 *
 * Cron schedule: Monday 05:00 WAT (04:00 UTC) → '0 4 * * 1'
 *
 * Requirements: 9.1, 13.1
 */

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Upserts the `content-discovery` workflow row and returns its id.
 * This guarantees the workflow registry entry exists before we write runs.
 */
async function upsertWorkflow(supabase: ReturnType<typeof createServerClient>): Promise<string> {
  // Try to fetch the existing workflow first
  const { data: existing } = await supabase
    .from('workflows')
    .select('id')
    .eq('name', 'content-discovery')
    .single()

  if (existing?.id) return existing.id

  // Insert if not found (race-safe: ignore conflict on `name` unique constraint)
  const { data: inserted, error } = await supabase
    .from('workflows')
    .insert({
      name: 'content-discovery',
      trigger_type: 'scheduled',
      category: 'content',
      cron_expression: '0 4 * * 1', // Monday 04:00 UTC = 05:00 WAT
      status: 'Active',
      is_paused: false,
    })
    .select('id')
    .single()

  if (error || !inserted) {
    // A concurrent request may have inserted the row — try fetching again
    const { data: retried } = await supabase
      .from('workflows')
      .select('id')
      .eq('name', 'content-discovery')
      .single()

    if (!retried?.id) {
      throw new Error(`Failed to upsert content-discovery workflow: ${error?.message ?? 'unknown error'}`)
    }
    return retried.id
  }

  return inserted.id
}

// ---------------------------------------------------------------------------
// POST handler
// ---------------------------------------------------------------------------

export async function POST(request: NextRequest): Promise<NextResponse> {
  // ------------------------------------------------------------------
  // 1. Authenticate: shared cron secret OR logged-in admin session
  // ------------------------------------------------------------------
  const secret = request.headers.get('x-content-job-secret')
  const expectedSecret = process.env.CONTENT_JOB_SECRET

  if (!expectedSecret) {
    console.error('[POST /api/content-jobs/weekly] CONTENT_JOB_SECRET env var is not set.')
    return NextResponse.json({ ok: false, error: 'Server misconfiguration' }, { status: 500 })
  }

  if (!secret || secret !== expectedSecret) {
    // Not a valid cron call — fall back to admin-session auth so the
    // Content Studio button works from the browser
    const denied = await requirePermission('content:write')(request)
    if (denied) return denied
  }

  // Authenticated as an admin rather than via the cron secret → manual run
  const triggerSource: 'scheduled' | 'manual' = !secret || secret !== expectedSecret ? 'manual' : 'scheduled'

  // ------------------------------------------------------------------
  // 2. Ensure workflow registry row exists; create a "Running" run row
  // ------------------------------------------------------------------
  const supabase = createServerClient()
  const startedAt = new Date()
  let workflowId: string
  let runId: string

  try {
    workflowId = await upsertWorkflow(supabase)

    const { data: runRow, error: runInsertError } = await supabase
      .from('workflow_runs')
      .insert({
        workflow_id: workflowId,
        status: 'Running',
        trigger_source: triggerSource,
        started_at: startedAt.toISOString(),
      })
      .select('id')
      .single()

    if (runInsertError || !runRow) {
      throw new Error(`Failed to insert workflow run: ${runInsertError?.message ?? 'unknown error'}`)
    }

    runId = runRow.id
  } catch (setupErr) {
    const message = setupErr instanceof Error ? setupErr.message : String(setupErr)
    console.error('[POST /api/content-jobs/weekly] Setup error:', message)
    return NextResponse.json({ ok: false, error: message }, { status: 500 })
  }

  // ------------------------------------------------------------------
  // 3. Run the content discovery pipeline
  // ------------------------------------------------------------------
  let discoveryResult: Awaited<ReturnType<typeof runWeeklyContentDiscovery>> | null = null
  let runStatus: 'Completed' | 'Failed' = 'Completed'
  let errorMessage: string | null = null

  try {
    discoveryResult = await runWeeklyContentDiscovery()

    // If the pipeline itself reported errors (non-fatal), still mark
    // Completed but surface them in the run log
    if (discoveryResult.errors.length > 0) {
      errorMessage = discoveryResult.errors.join(' | ')
    }
  } catch (err) {
    runStatus = 'Failed'
    errorMessage = err instanceof Error ? err.message : String(err)
    console.error('[POST /api/content-jobs/weekly] Discovery pipeline threw:', errorMessage)
  }

  // ------------------------------------------------------------------
  // 4. Update the workflow_runs row
  // ------------------------------------------------------------------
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

    // Keep last_run_at and last_run_duration_ms current on the workflow row
    await supabase
      .from('workflows')
      .update({
        last_run_at: completedAt.toISOString(),
        last_run_duration_ms: durationMs,
      })
      .eq('id', workflowId)
  } catch (logErr) {
    // Non-fatal — the discovery already ran; just warn
    console.warn(
      '[POST /api/content-jobs/weekly] Failed to update workflow run log:',
      logErr instanceof Error ? logErr.message : logErr
    )
  }

  // ------------------------------------------------------------------
  // 5. Return response
  // ------------------------------------------------------------------
  if (runStatus === 'Failed') {
    return NextResponse.json(
      { ok: false, error: errorMessage },
      { status: 500 }
    )
  }

  return NextResponse.json(
    { ok: true, result: discoveryResult },
    { status: 200 }
  )
}
