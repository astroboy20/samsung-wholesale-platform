/**
 * analytics-aggregate — Supabase Edge Function
 *
 * Scheduled function (daily at 01:00 UTC) that aggregates enquiry counts
 * and Google Search Console metrics for the previous day, then writes the
 * result to Supabase Storage as a JSON blob.
 *
 * Schedule: '0 1 * * *' (01:00 UTC daily)
 *
 * Steps:
 *  1. Guard against emergency stop.
 *  2. Upsert the `analytics-aggregate` workflow registry row.
 *  3. Open a workflow_run with status = 'Running', trigger_source = 'scheduled'.
 *  4. Pull daily enquiry counts for yesterday from the `enquiries` table.
 *  5. Pull GSC search analytics for yesterday via the Search Analytics API.
 *     (Skipped gracefully if gsc_site_url or gsc_api_key settings are absent.)
 *  6. Write aggregate JSON to Storage: analytics/daily/{YYYY-MM-DD}.json
 *     and analytics/daily/latest.json (upsert both).
 *  7. Close the workflow_run as 'Completed' (or 'Failed' on error).
 *     Update workflows.last_run_at and last_run_duration_ms.
 *  8. Return { ok: true, date, enquiryCount, gscAvailable, durationMs }.
 *
 * Requirements: analytics aggregation workflow
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface EnquiryCountRow {
  date: string
  enquiry_count: number
}

interface GscRow {
  clicks: number
  impressions: number
  ctr: number
  position: number
}

interface DailyAnalytics {
  date: string
  enquiry_count: number
  gsc: GscRow | null
  generated_at: string
}

interface GscApiResponse {
  rows?: Array<{
    keys: string[]
    clicks: number
    impressions: number
    ctr: number
    position: number
  }>
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Returns yesterday's date as a YYYY-MM-DD string in UTC. */
function getYesterdayDate(): string {
  const d = new Date()
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

Deno.serve(async (_req: Request): Promise<Response> => {
  try {
  const startedAt = new Date()

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')

  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(
      JSON.stringify({ ok: false, error: 'Missing Supabase environment variables' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } },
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
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    )
  }

  // -------------------------------------------------------------------------
  // 2. Upsert workflow registry row (INSERT OR IGNORE on name conflict)
  // -------------------------------------------------------------------------
  await supabase
    .from('workflows')
    .upsert({
      name: 'analytics-aggregate',
      trigger_type: 'scheduled',
      category: 'analytics',
      cron_expression: '0 1 * * *',
      status: 'Active',
      is_paused: false,
    }, { onConflict: 'name', ignoreDuplicates: true })

  // Fetch the workflow id
  const { data: workflowRow } = await supabase
    .from('workflows')
    .select('id')
    .eq('name', 'analytics-aggregate')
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
    const yesterday = getYesterdayDate()

    // -----------------------------------------------------------------------
    // 4. Pull daily enquiry counts for yesterday
    // -----------------------------------------------------------------------
    // Fetch rows submitted in the last 2 days and aggregate on the JS side.
    // This avoids requiring a database RPC while staying compatible with
    // the Supabase JS client's column-select API.
    const twoDaysAgo = new Date()
    twoDaysAgo.setUTCDate(twoDaysAgo.getUTCDate() - 2)

    const { data: enquiryRows, error: enquiryError } = await supabase
      .from('enquiries')
      .select('submitted_at')
      .gte('submitted_at', twoDaysAgo.toISOString())

    if (enquiryError) {
      throw new Error(`Failed to query enquiries: ${enquiryError.message}`)
    }

    // Aggregate counts per date on the JS side
    const countsByDate: Record<string, number> = {}
    for (const row of enquiryRows ?? []) {
      const date = (row.submitted_at as string).slice(0, 10)
      countsByDate[date] = (countsByDate[date] ?? 0) + 1
    }

    const dailyCounts: EnquiryCountRow[] = Object.entries(countsByDate)
      .map(([date, enquiry_count]) => ({ date, enquiry_count }))
      .sort((a, b) => b.date.localeCompare(a.date))

    const yesterdayCount = dailyCounts.find((r) => r.date === yesterday)?.enquiry_count ?? 0

    // -----------------------------------------------------------------------
    // 5. Pull GSC data for yesterday
    // -----------------------------------------------------------------------
    const { data: gscSiteUrlRow } = await supabase
      .from('settings')
      .select('value_text')
      .eq('key', 'gsc_site_url')
      .single()

    const { data: gscApiKeyRow } = await supabase
      .from('settings')
      .select('value_text')
      .eq('key', 'gsc_api_key')
      .single()

    const gscSiteUrl: string | null = gscSiteUrlRow?.value_text ?? null
    const gscApiKey: string | null = gscApiKeyRow?.value_text ?? null

    let gscData: GscRow | null = null
    let gscAvailable = false

    if (gscSiteUrl && gscApiKey) {
      try {
        const encodedSiteUrl = encodeURIComponent(gscSiteUrl)
        const gscEndpoint =
          `https://www.googleapis.com/webmasters/v3/sites/${encodedSiteUrl}/searchAnalytics/query?key=${gscApiKey}`

        const gscRequestBody = {
          startDate: yesterday,
          endDate: yesterday,
          dimensions: ['date'],
          rowLimit: 10,
        }

        const gscResponse = await fetch(gscEndpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(gscRequestBody),
        })

        if (gscResponse.ok) {
          const gscJson = (await gscResponse.json()) as GscApiResponse
          const firstRow = gscJson.rows?.[0]

          if (firstRow) {
            gscData = {
              clicks: firstRow.clicks,
              impressions: firstRow.impressions,
              ctr: firstRow.ctr,
              position: firstRow.position,
            }
            gscAvailable = true
          }
        } else {
          const errText = await gscResponse.text().catch(() => '(unreadable)')
          console.warn(`GSC API returned ${gscResponse.status}: ${errText}`)
        }
      } catch (gscErr: unknown) {
        // Non-fatal: log a warning and continue without GSC data
        const msg = gscErr instanceof Error ? gscErr.message : String(gscErr)
        console.warn(`GSC fetch failed (non-fatal): ${msg}`)
      }
    } else {
      console.warn(
        'GSC step skipped: gsc_site_url or gsc_api_key setting is missing or empty.',
      )
    }

    // -----------------------------------------------------------------------
    // 6. Write aggregate results to Supabase Storage
    // -----------------------------------------------------------------------
    const generatedAt = new Date().toISOString()
    const analyticsPayload: DailyAnalytics = {
      date: yesterday,
      enquiry_count: yesterdayCount,
      gsc: gscData,
      generated_at: generatedAt,
    }

    const jsonBlob = JSON.stringify(analyticsPayload)
    const uploadOptions = { contentType: 'application/json', upsert: true }

    // Write dated file: analytics/daily/YYYY-MM-DD.json
    const { error: uploadError } = await supabase.storage
      .from('site-assets')
      .upload(`analytics/daily/${yesterday}.json`, jsonBlob, uploadOptions)

    if (uploadError) {
      throw new Error(`Storage upload failed for dated file: ${uploadError.message}`)
    }

    // Write / overwrite latest.json
    const { error: latestError } = await supabase.storage
      .from('site-assets')
      .upload('analytics/daily/latest.json', jsonBlob, uploadOptions)

    if (latestError) {
      throw new Error(`Storage upload failed for latest.json: ${latestError.message}`)
    }

    // -----------------------------------------------------------------------
    // 7. Close the workflow_run as 'Completed'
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
    // 8. Return success
    // -----------------------------------------------------------------------
    return new Response(
      JSON.stringify({
        ok: true,
        date: yesterday,
        enquiryCount: yesterdayCount,
        gscAvailable,
        durationMs,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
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
      try {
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
      } catch { /* best-effort */ }
    }

    if (workflowId) {
      try {
        await supabase
          .from('workflows')
          .update({
            last_run_at: failedAt.toISOString(),
            last_run_duration_ms: durationMs,
          })
          .eq('id', workflowId)
      } catch { /* best-effort */ }
    }

    return new Response(
      JSON.stringify({ ok: false, error: errorMessage }),
      { status: 500, headers: { 'Content-Type': 'application/json' } },
    )
  }
  } catch (outerErr: unknown) {
    // Top-level safety net — catches anything that escapes the inner try/catch
    const msg = outerErr instanceof Error ? outerErr.message : String(outerErr)
    return new Response(
      JSON.stringify({ ok: false, error: `Unhandled error: ${msg}` }),
      { status: 500, headers: { 'Content-Type': 'application/json' } },
    )
  }
})
