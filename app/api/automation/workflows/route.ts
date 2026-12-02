import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { requirePermission } from '@/lib/admin-auth'

/**
 * GET /api/automation/workflows
 *
 * Returns all workflow rows joined with the most recent run status/error.
 *
 * Requirements: 16.2
 */
export async function GET(request: NextRequest) {
  const denied = await requirePermission('workflows:read')(request)
  if (denied) return denied

  const supabase = createServerClient()

  // LEFT JOIN LATERAL to pick the most recent workflow_runs row per workflow
  const { data, error } = await supabase.rpc('get_workflows_with_last_run').then(
    // If the RPC doesn't exist, fall back to raw SQL via from().select()
    (res) => res
  )

  if (error || !data) {
    // Fallback: use a plain select on workflows and join via JS if needed.
    // We use the documented SQL query pattern via a raw query.
    const { data: workflows, error: wfError } = await supabase
      .from('workflows')
      .select(
        `id, name, trigger_type, category, cron_expression, status, is_paused,
         last_run_at, last_run_duration_ms`
      )
      .order('name')

    if (wfError) {
      console.error('[GET /api/automation/workflows] Supabase error:', wfError.message)
      return NextResponse.json({ error: 'Failed to fetch workflows' }, { status: 500 })
    }

    // For each workflow, fetch the latest run separately (N+1 acceptable for
    // small workflow sets; a Supabase function would be preferred at scale)
    const enriched = await Promise.all(
      (workflows ?? []).map(async (w) => {
        const { data: runs } = await supabase
          .from('workflow_runs')
          .select('status, error_message')
          .eq('workflow_id', w.id)
          .order('started_at', { ascending: false })
          .limit(1)

        const latestRun = runs?.[0] ?? null
        return {
          ...w,
          last_run_status: latestRun?.status ?? null,
          last_run_error: latestRun?.error_message ?? null,
        }
      })
    )

    return NextResponse.json({ workflows: enriched })
  }

  // RPC succeeded — shape the response
  return NextResponse.json({ workflows: data })
}
