import 'server-only'

import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createServerClient } from '@/lib/supabase/server'
import { sanityClient } from '@/lib/sanity/client'
import { requirePermission } from '@/lib/admin-auth'
import { generateBrief } from '@/lib/content/generate-brief'
import { generateArticle } from '@/lib/content/generate-article'
import { runQualityChecks, type SanityBlogPost, type CheckResult } from '@/lib/content/quality-checks'

/**
 * POST /api/content-jobs/generate
 *
 * Manual article generation endpoint. Allows an admin to promote a specific
 * contentIdea to a full article outside the weekly cycle.
 *
 * Flow:
 *   1. Admin auth check (requires content:write permission)
 *   2. Validate request body { ideaId }
 *   3. generateBrief(ideaId) → generateArticle(ideaId) → fetch post from Sanity
 *   4. runQualityChecks(post)
 *   5. If quality passes: set editorialStatus to 'approved' and schedule next slot
 *   6. Log to Supabase workflow_runs as 'content-generation' (trigger_source: 'manual')
 *   7. Return { ok, postId, qualityPassed, checks }
 *
 * Requirements: 9.4, 9.5, 9.6
 */

// ---------------------------------------------------------------------------
// Validation schema
// ---------------------------------------------------------------------------

const GenerateSchema = z.object({ ideaId: z.string().min(1) })

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Upserts the `content-generation` workflow row and returns its id.
 */
async function upsertWorkflow(supabase: ReturnType<typeof createServerClient>): Promise<string> {
  const { data: existing } = await supabase
    .from('workflows')
    .select('id')
    .eq('name', 'content-generation')
    .single()

  if (existing?.id) return existing.id

  const { data: inserted, error } = await supabase
    .from('workflows')
    .insert({
      name: 'content-generation',
      trigger_type: 'manual',
      category: 'content',
      cron_expression: null,
      status: 'Active',
      is_paused: false,
    })
    .select('id')
    .single()

  if (error || !inserted) {
    const { data: retried } = await supabase
      .from('workflows')
      .select('id')
      .eq('name', 'content-generation')
      .single()

    if (!retried?.id) {
      throw new Error(`Failed to upsert content-generation workflow: ${error?.message ?? 'unknown error'}`)
    }
    return retried.id
  }

  return inserted.id
}

/**
 * Computes the next Tuesday (dayOfWeek=2) or Friday (dayOfWeek=5) at
 * 09:00 WAT (08:00 UTC) relative to now, offset by the given number of weeks.
 */
function getNextWeekday(dayOfWeek: 2 | 5, offsetWeeks = 0): Date {
  const now = new Date()
  const result = new Date(now)
  const currentDay = now.getDay()
  let daysUntil = dayOfWeek - currentDay
  if (daysUntil <= 0) daysUntil += 7
  result.setDate(now.getDate() + daysUntil + offsetWeeks * 7)
  result.setUTCHours(8, 0, 0, 0)
  return result
}

/**
 * Finds the next available Tuesday or Friday 09:00 WAT slot that is not
 * already taken by an approved blogPost in Sanity.
 *
 * Checks up to 8 weeks out. Within each week, Tuesday is preferred over Friday.
 */
async function getNextAvailableSlot(): Promise<Date> {
  // Fetch all scheduledPublishAt values for currently approved posts
  const approvedPosts = await sanityClient.fetch<Array<{ scheduledPublishAt: string | null }>>(
    `*[_type == "blogPost" && editorialStatus == "approved"] { scheduledPublishAt }`
  )

  const takenSlots = new Set<number>(
    approvedPosts
      .map((p) => p.scheduledPublishAt)
      .filter((s): s is string => !!s)
      .map((s) => new Date(s).getTime())
  )

  for (let week = 0; week < 8; week++) {
    const tuesday = getNextWeekday(2, week)
    if (!takenSlots.has(tuesday.getTime())) {
      return tuesday
    }

    const friday = getNextWeekday(5, week)
    if (!takenSlots.has(friday.getTime())) {
      return friday
    }
  }

  // Fallback: return Tuesday 8 weeks out (should never reach here in practice)
  return getNextWeekday(2, 8)
}

// ---------------------------------------------------------------------------
// POST handler
// ---------------------------------------------------------------------------

export async function POST(request: NextRequest): Promise<NextResponse> {
  // ------------------------------------------------------------------
  // 1. Admin auth check
  // ------------------------------------------------------------------
  const denied = await requirePermission('content:write')(request)
  if (denied) return denied

  // ------------------------------------------------------------------
  // 2. Parse and validate request body
  // ------------------------------------------------------------------
  let ideaId: string
  try {
    const body: unknown = await request.json()
    const parsed = GenerateSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: 'Invalid request body', details: parsed.error.flatten() },
        { status: 400 }
      )
    }
    ideaId = parsed.data.ideaId
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Invalid JSON in request body' },
      { status: 400 }
    )
  }

  // ------------------------------------------------------------------
  // 3. Ensure workflow registry row exists; open a "Running" run row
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
        trigger_source: 'manual',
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
    console.error('[POST /api/content-jobs/generate] Setup error:', message)
    return NextResponse.json({ ok: false, error: message }, { status: 500 })
  }

  // ------------------------------------------------------------------
  // 4. Run the generation pipeline
  // ------------------------------------------------------------------
  let postId: string | null = null
  let qualityPassed = false
  let checks: CheckResult[] = []
  let runStatus: 'Completed' | 'Failed' = 'Completed'
  let errorMessage: string | null = null

  try {
    // 4a. Generate brief
    await generateBrief(ideaId)

    // 4b. Generate article — returns the new blogPost _id
    postId = await generateArticle(ideaId)

    // 4c. Fetch the created blogPost from Sanity
    const blogPost = await sanityClient.fetch<SanityBlogPost | null>(
      `*[_type == "blogPost" && _id == $id][0] {
        _id,
        title,
        body,
        primaryKeyword,
        metaDescription,
        editorialStatus
      }`,
      { id: postId }
    )

    if (!blogPost) {
      throw new Error(`Generated blogPost not found in Sanity: ${postId}`)
    }

    // 4d. Run quality checks
    const qualityResult = await runQualityChecks(blogPost)
    checks = qualityResult.checks
    qualityPassed = qualityResult.failCount === 0

    // 4e. If quality passed, schedule the post for the next available slot
    //     (quality-checks.ts already patched editorialStatus to 'approved';
    //     we now also set the scheduledPublishAt field)
    if (qualityPassed) {
      const slot = await getNextAvailableSlot()
      await sanityClient
        .patch(postId)
        .set({
          editorialStatus: 'approved',
          scheduledPublishAt: slot.toISOString(),
        })
        .commit()
    }
    // If quality failed, quality-checks.ts already patched editorialStatus
    // to 'inReview' — nothing more to do here.
  } catch (err) {
    runStatus = 'Failed'
    errorMessage = err instanceof Error ? err.message : String(err)
    console.error('[POST /api/content-jobs/generate] Pipeline error:', errorMessage)
  }

  // ------------------------------------------------------------------
  // 5. Close the workflow run row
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

    await supabase
      .from('workflows')
      .update({
        last_run_at: completedAt.toISOString(),
        last_run_duration_ms: durationMs,
      })
      .eq('id', workflowId)
  } catch (logErr) {
    console.warn(
      '[POST /api/content-jobs/generate] Failed to update workflow run log:',
      logErr instanceof Error ? logErr.message : logErr
    )
  }

  // ------------------------------------------------------------------
  // 6. Return response
  // ------------------------------------------------------------------
  if (runStatus === 'Failed') {
    return NextResponse.json(
      { ok: false, error: errorMessage },
      { status: 500 }
    )
  }

  return NextResponse.json(
    {
      ok: true,
      postId: postId!,
      qualityPassed,
      checks,
    },
    { status: 200 }
  )
}
