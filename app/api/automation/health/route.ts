import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { requirePermission } from '@/lib/admin-auth'

/**
 * GET /api/automation/health
 *
 * Computes a system health score as the percentage of successful
 * (Completed) workflow runs over the preceding 30 days.
 *
 * Formula: (completed_count / total_count) * 100
 * - Returns 100 when total_count is 0 (no runs means no failures).
 * - Score is rounded to two decimal places.
 *
 * Response body:
 * {
 *   health_score: number,   // 0–100, percentage of completed runs
 *   completed_count: number,
 *   total_count: number,
 *   since: string            // ISO 8601 timestamp — start of the 30-day window
 * }
 *
 * Requirements: 13.7
 */
export async function GET(request: NextRequest) {
  const denied = await requirePermission('workflows:read')(request)
  if (denied) return denied

  const supabase = createServerClient()

  // Compute the start of the 30-day window
  const since = new Date()
  since.setDate(since.getDate() - 30)
  const sinceIso = since.toISOString()

  // Fetch all workflow_runs in the last 30 days (status and started_at only)
  const { data: runs, error } = await supabase
    .from('workflow_runs')
    .select('status')
    .gte('started_at', sinceIso)

  if (error) {
    console.error('[GET /api/automation/health] Supabase error:', error.message)
    return NextResponse.json({ error: 'Failed to fetch workflow runs' }, { status: 500 })
  }

  const allRuns = runs ?? []
  const totalCount = allRuns.length
  const completedCount = allRuns.filter((r) => r.status === 'Completed').length

  // When there are no runs, the system is considered fully healthy (100%)
  const healthScore = totalCount === 0 ? 100 : Math.round((completedCount / totalCount) * 10000) / 100

  return NextResponse.json({
    health_score: healthScore,
    completed_count: completedCount,
    total_count: totalCount,
    since: sinceIso,
  })
}
