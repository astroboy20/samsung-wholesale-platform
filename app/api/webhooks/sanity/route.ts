import 'server-only'

import { NextRequest, NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { createServerClient } from '@/lib/supabase/server'

/**
 * POST /api/webhooks/sanity
 *
 * Receives Sanity GROQ-powered webhooks when a blogPost document changes.
 * Triggers ISR revalidation for /blog, /blog/[slug], and /sitemap.xml
 * when editorialStatus transitions to 'published' or 'draft' (unpublish).
 *
 * Authentication: validated via `sanity-webhook-secret` header against
 * the SANITY_WEBHOOK_SECRET environment variable.
 *
 * Requirements: 33.1
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface SanityWebhookPayload {
  _type?: string
  _id?: string
  slug?: { current?: string }
  editorialStatus?: string
  [key: string]: unknown
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Upserts the `sitemap-rebuild` workflow row and returns its id.
 */
async function upsertWorkflow(supabase: ReturnType<typeof createServerClient>): Promise<string> {
  const { data: existing } = await supabase
    .from('workflows')
    .select('id')
    .eq('name', 'sitemap-rebuild')
    .single()

  if (existing?.id) return existing.id

  const { data: inserted, error } = await supabase
    .from('workflows')
    .insert({
      name: 'sitemap-rebuild',
      trigger_type: 'event',
      category: 'content',
      cron_expression: null,
      status: 'Active',
      is_paused: false,
    })
    .select('id')
    .single()

  if (error || !inserted) {
    // Race condition — another request inserted it concurrently; re-fetch
    const { data: retried } = await supabase
      .from('workflows')
      .select('id')
      .eq('name', 'sitemap-rebuild')
      .single()

    if (!retried?.id) {
      throw new Error(`Failed to upsert sitemap-rebuild workflow: ${error?.message ?? 'unknown error'}`)
    }
    return retried.id
  }

  return inserted.id
}

/**
 * Writes a workflow_runs row for the sitemap-rebuild workflow.
 * Never throws — logs failures to console and returns without breaking
 * the HTTP response.
 */
async function logWorkflowRun(
  supabase: ReturnType<typeof createServerClient>,
  status: 'Completed' | 'Failed',
  startedAt: Date,
  completedAt: Date,
  errorMessage?: string
): Promise<void> {
  try {
    const workflowId = await upsertWorkflow(supabase)

    await supabase.from('workflow_runs').insert({
      workflow_id: workflowId,
      status,
      trigger_source: 'event',
      started_at: startedAt.toISOString(),
      completed_at: completedAt.toISOString(),
      duration_ms: completedAt.getTime() - startedAt.getTime(),
      error_message: errorMessage ?? null,
    })
  } catch (err) {
    console.warn(
      '[POST /api/webhooks/sanity] Failed to log workflow run:',
      err instanceof Error ? err.message : err
    )
  }
}

/**
 * Fire-and-forget call to /api/revalidate for edge cache busting.
 */
function fireRevalidate(paths: string[]): void {
  const secret = process.env.NEXT_REVALIDATION_SECRET
  const appUrl = process.env.NEXT_PUBLIC_APP_URL

  if (!secret || !appUrl) return

  const baseUrl = appUrl.startsWith('http') ? appUrl : `https://${appUrl}`

  void fetch(`${baseUrl}/api/revalidate`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-revalidation-secret': secret,
    },
    body: JSON.stringify({ paths }),
  }).catch((err) => {
    console.warn(
      '[POST /api/webhooks/sanity] Fire-and-forget revalidation call failed:',
      err instanceof Error ? err.message : err
    )
  })
}

// ---------------------------------------------------------------------------
// POST handler
// ---------------------------------------------------------------------------

export async function POST(request: NextRequest): Promise<NextResponse> {
  const startedAt = new Date()

  // ------------------------------------------------------------------
  // 1. Validate shared secret
  // ------------------------------------------------------------------
  const incomingSecret = request.headers.get('sanity-webhook-secret')
  const expectedSecret = process.env.SANITY_WEBHOOK_SECRET

  if (!expectedSecret || !incomingSecret || incomingSecret !== expectedSecret) {
    return NextResponse.json({ ok: false, error: 'Unauthorised' }, { status: 401 })
  }

  // ------------------------------------------------------------------
  // 2. Parse payload
  // ------------------------------------------------------------------
  let payload: SanityWebhookPayload
  try {
    payload = (await request.json()) as SanityWebhookPayload
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON body' }, { status: 400 })
  }

  const { _type, editorialStatus } = payload

  // ------------------------------------------------------------------
  // 3. Guard: only act on blogPost documents with a relevant status
  // ------------------------------------------------------------------
  const isBlogPost = _type === 'blogPost'
  const isRelevantStatus =
    editorialStatus === 'published' || editorialStatus === 'approved' || editorialStatus === 'draft'

  if (!isBlogPost || !isRelevantStatus) {
    // Not an event we care about — acknowledge without side-effects
    return NextResponse.json({ ok: true }, { status: 200 })
  }

  // ------------------------------------------------------------------
  // 4. Trigger ISR revalidation
  // ------------------------------------------------------------------
  const supabase = createServerClient()

  try {
    revalidatePath('/blog')
    revalidatePath('/blog/[slug]', 'page')
    revalidatePath('/sitemap.xml')

    // Fire-and-forget call for edge cache busting
    fireRevalidate(['/blog', '/sitemap.xml'])

    const completedAt = new Date()
    await logWorkflowRun(supabase, 'Completed', startedAt, completedAt)

    return NextResponse.json({ ok: true }, { status: 200 })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[POST /api/webhooks/sanity] Revalidation error:', message)

    const completedAt = new Date()
    await logWorkflowRun(supabase, 'Failed', startedAt, completedAt, message)

    return NextResponse.json({ ok: false, error: message }, { status: 500 })
  }
}
