import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { requirePermission } from '@/lib/admin-auth'

/**
 * GET /api/automation/workflows
 *
 * Returns all workflow rows enriched with:
 *   - last_run_at           (from workflows table)
 *   - last_run_duration_ms  (from workflows table)
 *   - last_run_status       (from the most recent workflow_runs row)
 *   - last_run_error        (error_message from the most recent workflow_runs row)
 *
 * Requirements: 13.1
 */
export async function GET(request: NextRequest) {
  const denied = await requirePermission('workflows:read')(request)
  if (denied) return denied

  const supabase = createServerClient()

  // Fetch all workflows ordered by name
  const { data: workflows, error: wfError } = await supabase
    .from('workflows')
    .select(
      'id, name, trigger_type, category, cron_expression, status, is_paused, last_run_at, last_run_duration_ms'
    )
    .order('name')

  if (wfError) {
    console.error('[GET /api/automation/workflows] Supabase error:', wfError.message)
    return NextResponse.json({ error: 'Failed to fetch workflows' }, { status: 500 })
  }

  const workflowList = workflows ?? []

  if (workflowList.length === 0) {
    return NextResponse.json({ workflows: [] })
  }

  // For each workflow, fetch the single most-recent workflow_runs row.
  // The workflow set is small (< 20 rows) so N+1 is acceptable here.
  const enriched = await Promise.all(
    workflowList.map(async (w) => {
      const { data: runs } = await supabase
        .from('workflow_runs')
        .select('status, error_message, started_at, completed_at, duration_ms, trigger_source')
        .eq('workflow_id', w.id)
        .order('started_at', { ascending: false })
        .limit(1)

      const latestRun = runs?.[0] ?? null

      return {
        id: w.id,
        name: w.name,
        trigger_type: w.trigger_type,
        category: w.category,
        cron_expression: w.cron_expression,
        status: w.status,
        is_paused: w.is_paused,
        last_run_at: w.last_run_at,
        last_run_duration_ms: w.last_run_duration_ms,
        // Enriched from the most recent workflow_runs row
        last_run_status: latestRun?.status ?? null,
        last_run_error: latestRun?.error_message ?? null,
        last_run_trigger_source: latestRun?.trigger_source ?? null,
      }
    })
  )

  return NextResponse.json({ workflows: enriched })
}
