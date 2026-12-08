import 'server-only'

import { NextRequest, NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { createServerClient } from '@/lib/supabase/server'
import { sanityClient } from '@/lib/sanity/client'

/**
 * POST /api/content-jobs/publish
 *
 * Auto-publisher job: finds all Sanity blogPost documents with
 * editorialStatus == 'approved' and scheduledPublishAt <= now(), waits for
 * the 24-hour admin review window to have elapsed since the last update, and
 * publishes each one by patching editorialStatus to 'published'.
 *
 * - Posts manually set to 'rejected' within the 24-hour window are skipped.
 * - Triggers ISR revalidation on /blog and /blog/[slug] after each publish.
 * - Logs each run to the Supabase workflow_runs table.
 *
 * Cron schedule: Tuesday and Friday 09:00 WAT (08:00 UTC) → '0 8 * * 2,5'
 *
 * Requirements: 9.8, 13.1
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface SanityApprovedPost {
  _id: string
  _updatedAt: string
  title: string
  slug: { current: string }
  editorialStatus: string
  scheduledPublishAt: string
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Upserts the `content-publisher` workflow row and returns its id.
 */
async function upsertWorkflow(supabase: ReturnType<typeof createServerClient>): Promise<string> {
  const { data: existing } = await supabase
    .from('workflows')
    .select('id')
    .eq('name', 'content-publisher')
    .single()

  if (existing?.id) return existing.id

  const { data: inserted, error } = await supabase
    .from('workflows')
    .insert({
      name: 'content-publisher',
      trigger_type: 'scheduled',
      category: 'content',
      cron_expression: '0 8 * * 2,5', // Tue + Fri 08:00 UTC = 09:00 WAT
      status: 'Active',
      is_paused: false,
    })
    .select('id')
    .single()

  if (error || !inserted) {
    const { data: retried } = await supabase
      .from('workflows')
      .select('id')
      .eq('name', 'content-publisher')
      .single()

    if (!retried?.id) {
      throw new Error(`Failed to upsert content-publisher workflow: ${error?.message ?? 'unknown error'}`)
    }
    return retried.id
  }

  return inserted.id
}

/**
 * Triggers ISR revalidation for a specific blog post slug.
 * Requires NEXT_REVALIDATION_SECRET to be set.
 */
async function revalidateBlogPost(slug: string): Promise<void> {
  // Use Next.js built-in revalidatePath for same-process revalidation
  revalidatePath('/blog')
  revalidatePath(`/blog/${slug}`)

  // Also call the external revalidation endpoint if configured, so that
  // other Next.js instances / CDN edges are notified
  const secret = process.env.NEXT_REVALIDATION_SECRET
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? process.env.VERCEL_URL

  if (secret && appUrl) {
    const baseUrl = appUrl.startsWith('http') ? appUrl : `https://${appUrl}`

    // Fire-and-forget — don't block publishing on revalidation network call
    void fetch(`${baseUrl}/api/revalidate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-revalidation-secret': secret,
      },
      body: JSON.stringify({ paths: ['/blog', `/blog/${slug}`] }),
    }).catch((err) => {
      console.warn(
        `[POST /api/content-jobs/publish] Revalidation call failed for /blog/${slug}:`,
        err instanceof Error ? err.message : err
      )
    })
  }
}

// ---------------------------------------------------------------------------
// POST handler
// ---------------------------------------------------------------------------

export async function POST(request: NextRequest): Promise<NextResponse> {
  // ------------------------------------------------------------------
  // 1. Verify shared secret
  // ------------------------------------------------------------------
  const secret = request.headers.get('x-content-job-secret')
  const expectedSecret = process.env.CONTENT_JOB_SECRET

  if (!expectedSecret) {
    console.error('[POST /api/content-jobs/publish] CONTENT_JOB_SECRET env var is not set.')
    return NextResponse.json({ ok: false, error: 'Server misconfiguration' }, { status: 500 })
  }

  if (!secret || secret !== expectedSecret) {
    return NextResponse.json({ ok: false, error: 'Unauthorised' }, { status: 401 })
  }

  // ------------------------------------------------------------------
  // 2. Ensure workflow registry row exists; open a "Running" run row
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
        trigger_source: 'scheduled',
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
    console.error('[POST /api/content-jobs/publish] Setup error:', message)
    return NextResponse.json({ ok: false, error: message }, { status: 500 })
  }

  // ------------------------------------------------------------------
  // 3. Query Sanity for approved posts due for publishing
  // ------------------------------------------------------------------
  const now = new Date()
  const twentyFourHoursAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000)

  const publishedSlugs: string[] = []
  const skippedIds: string[] = []
  const errors: string[] = []
  let runStatus: 'Completed' | 'Failed' = 'Completed'

  try {
    // Fetch all approved posts whose scheduled publish time has passed
    const candidatePosts = await sanityClient.fetch<SanityApprovedPost[]>(
      `*[_type == "blogPost" && editorialStatus == "approved" && scheduledPublishAt <= $now] {
        _id,
        _updatedAt,
        title,
        "slug": slug,
        editorialStatus,
        scheduledPublishAt
      }`,
      { now: now.toISOString() }
    )

    for (const post of candidatePosts) {
      try {
        const slug = post.slug?.current

        if (!slug) {
          errors.push(`Post ${post._id} ("${post.title}") has no slug — skipped.`)
          skippedIds.push(post._id)
          continue
        }

        // ----------------------------------------------------------
        // 4. Enforce 24-hour admin review window
        //    _updatedAt is when the document was last changed in Sanity.
        //    If it was updated less than 24 hours ago, the admin may still
        //    be reviewing it — skip for now.
        // ----------------------------------------------------------
        const updatedAt = new Date(post._updatedAt)
        if (updatedAt > twentyFourHoursAgo) {
          skippedIds.push(post._id)
          continue
        }

        // ----------------------------------------------------------
        // 5. Re-fetch the latest editorialStatus to catch rejections
        //    that happened during the review window (Sanity is the
        //    source of truth here — the initial query uses a snapshot).
        // ----------------------------------------------------------
        const latestStatus = await sanityClient.fetch<{ editorialStatus: string } | null>(
          `*[_type == "blogPost" && _id == $id][0] { editorialStatus }`,
          { id: post._id }
        )

        if (latestStatus?.editorialStatus === 'rejected') {
          skippedIds.push(post._id)
          continue
        }

        // ----------------------------------------------------------
        // 6. Publish: patch editorialStatus and set publishedAt
        // ----------------------------------------------------------
        await sanityClient
          .patch(post._id)
          .set({
            editorialStatus: 'published',
            publishedAt: now.toISOString(),
          })
          .commit()

        publishedSlugs.push(slug)

        // ----------------------------------------------------------
        // 7. Trigger ISR revalidation so the Next.js cache serves
        //    fresh content immediately
        // ----------------------------------------------------------
        await revalidateBlogPost(slug)

        // ----------------------------------------------------------
        // 8. Log each published post to Supabase workflow_runs as a
        //    separate informational run entry
        // ----------------------------------------------------------
        try {
          const { data: postRunRow } = await supabase
            .from('workflow_runs')
            .insert({
              workflow_id: workflowId,
              status: 'Completed',
              trigger_source: 'scheduled',
              started_at: startedAt.toISOString(),
              completed_at: now.toISOString(),
              duration_ms: now.getTime() - startedAt.getTime(),
              error_message: `Published: "${post.title}" (/${slug})`,
            })
            .select('id')
            .single()

          void postRunRow // acknowledgement only
        } catch {
          // Non-fatal logging failure
        }
      } catch (postErr) {
        const message = `Failed to publish post ${post._id} ("${post.title}"): ${postErr instanceof Error ? postErr.message : String(postErr)}`
        console.error('[POST /api/content-jobs/publish]', message)
        errors.push(message)
      }
    }
  } catch (queryErr) {
    runStatus = 'Failed'
    const message = queryErr instanceof Error ? queryErr.message : String(queryErr)
    console.error('[POST /api/content-jobs/publish] Sanity query error:', message)
    errors.push(message)
  }

  // ------------------------------------------------------------------
  // 9. Close the top-level workflow run row
  // ------------------------------------------------------------------
  const completedAt = new Date()
  const durationMs = completedAt.getTime() - startedAt.getTime()
  const errorMessage = errors.length > 0 ? errors.join(' | ') : null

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
      '[POST /api/content-jobs/publish] Failed to update workflow run log:',
      logErr instanceof Error ? logErr.message : logErr
    )
  }

  // ------------------------------------------------------------------
  // 10. Return response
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
      result: {
        published: publishedSlugs.length,
        publishedSlugs,
        skipped: skippedIds.length,
        errors,
      },
    },
    { status: 200 }
  )
}
