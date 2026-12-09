/**
 * lead-score — Supabase Edge Function
 *
 * Event-driven function that dequeues from the `lead-score` pgmq queue
 * and recalculates each lead's score based on configurable criteria:
 *
 *   1. Enquiry quantity   — more enquiries → higher intent
 *   2. Buyer country      — priority markets score higher
 *   3. Business type      — inferred from business_name keywords
 *
 * Score is clamped to [1, 100]. Both `leads.score` and `leads.score_breakdown`
 * are updated atomically per lead.
 *
 * Steps:
 *  1. Guard against emergency stop.
 *  2. Upsert the `lead-score` workflow registry row.
 *  3. Open a workflow_run with status = 'Running', trigger_source = 'event'.
 *  4. Load scoring weights from the `settings` table (with defaults).
 *  5. Dequeue up to 20 messages from the `lead-score` queue.
 *  6. For each message: fetch the lead, compute score, UPDATE leads.
 *  7. Close the workflow_run as 'Completed' (or 'Failed' on error).
 *  8. Return { ok: true, processedCount, durationMs }.
 *
 * Requirements: 6.3
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface LeadScoreMessage {
  lead_id: string
}

interface PgmqMessage<T> {
  msg_id: number
  message: T
}

interface LeadRow {
  id: string
  email: string
  country: string | null
  business_name: string
  enquiry_count: number
  status: string
}

export interface ScoreBreakdown {
  enquiry_quantity: {
    score: number
    max: number
    value: number
    description: string
  }
  country_priority: {
    score: number
    max: number
    value: string
    description: string
  }
  business_type: {
    score: number
    max: number
    value: string
    description: string
  }
  total: number
  computed_at: string
}

// ---------------------------------------------------------------------------
// Scoring helpers
// ---------------------------------------------------------------------------

/**
 * Score based on how many enquiries this lead has submitted.
 *
 * Weights (max 40 points):
 *   1  enquiry  →  10
 *   2  enquiries → 20
 *   3  enquiries → 30
 *   4+ enquiries → 40
 */
function scoreEnquiryQuantity(enquiryCount: number): number {
  if (enquiryCount >= 4) return 40
  if (enquiryCount === 3) return 30
  if (enquiryCount === 2) return 20
  return 10 // 1 enquiry (minimum; leads always have at least one)
}

/**
 * Score based on the buyer's country.
 *
 * Priority market tiers (max 35 points):
 *   Tier 1 (key West/East Africa): 35
 *   Tier 2 (broader Africa / diaspora hubs): 20
 *   Tier 3 (rest of world): 10
 */
const TIER_1_COUNTRIES = new Set([
  'nigeria',
  'ghana',
  'kenya',
  'south africa',
  'ethiopia',
  'tanzania',
  'uganda',
])

const TIER_2_COUNTRIES = new Set([
  'cameroon',
  'senegal',
  'ivory coast',
  "côte d'ivoire",
  'zimbabwe',
  'zambia',
  'rwanda',
  'angola',
  'mozambique',
  'united kingdom',
  'united states',
  'canada',
  'germany',
  'netherlands',
])

function scoreCountry(country: string | null): { score: number; tier: string } {
  if (!country) return { score: 10, tier: 'unknown' }

  const normalised = country.toLowerCase().trim()

  if (TIER_1_COUNTRIES.has(normalised)) return { score: 35, tier: 'tier_1' }
  if (TIER_2_COUNTRIES.has(normalised)) return { score: 20, tier: 'tier_2' }
  return { score: 10, tier: 'tier_3' }
}

/**
 * Score based on business type inferred from the business name.
 *
 * Heuristics (max 25 points):
 *   Wholesale / distributor keywords → 25 (ideal buyer)
 *   Retailer / shop / store keywords → 18
 *   Tech / electronics keywords      → 12
 *   Unknown / generic                → 8
 */
const WHOLESALE_KEYWORDS = [
  'wholesale',
  'distributor',
  'distribution',
  'bulk',
  'trading',
  'traders',
  'import',
  'export',
  'supply',
  'supplier',
  'supplies',
]

const RETAILER_KEYWORDS = [
  'retail',
  'shop',
  'store',
  'mart',
  'market',
  'plaza',
  'outlet',
  'gadget',
  'phone',
  'mobile',
  'cellular',
]

const TECH_KEYWORDS = [
  'tech',
  'technology',
  'technologies',
  'digital',
  'electronics',
  'it ',
  'ict',
  'solutions',
  'systems',
]

function scoreBusinessType(businessName: string): { score: number; type: string } {
  const lower = businessName.toLowerCase()

  for (const kw of WHOLESALE_KEYWORDS) {
    if (lower.includes(kw)) return { score: 25, type: 'wholesale_distributor' }
  }

  for (const kw of RETAILER_KEYWORDS) {
    if (lower.includes(kw)) return { score: 18, type: 'retailer' }
  }

  for (const kw of TECH_KEYWORDS) {
    if (lower.includes(kw)) return { score: 12, type: 'tech_company' }
  }

  return { score: 8, type: 'general' }
}

/**
 * Compute the full lead score and breakdown.
 *
 * Max raw score: 40 + 35 + 25 = 100
 * No normalisation needed — the max already equals 100.
 * Clamped to [1, 100].
 */
function computeLeadScore(lead: LeadRow): { score: number; breakdown: ScoreBreakdown } {
  const enquiryScore = scoreEnquiryQuantity(lead.enquiry_count)
  const countryResult = scoreCountry(lead.country)
  const businessResult = scoreBusinessType(lead.business_name)

  const rawTotal = enquiryScore + countryResult.score + businessResult.score

  // Clamp to [1, 100]
  const finalScore = Math.min(100, Math.max(1, rawTotal))

  const breakdown: ScoreBreakdown = {
    enquiry_quantity: {
      score: enquiryScore,
      max: 40,
      value: lead.enquiry_count,
      description: `${lead.enquiry_count} enquiry/enquiries submitted`,
    },
    country_priority: {
      score: countryResult.score,
      max: 35,
      value: lead.country ?? 'unknown',
      description: `Country tier: ${countryResult.tier}`,
    },
    business_type: {
      score: businessResult.score,
      max: 25,
      value: businessResult.type,
      description: `Business type inferred from name: "${lead.business_name}"`,
    },
    total: finalScore,
    computed_at: new Date().toISOString(),
  }

  return { score: finalScore, breakdown }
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
  // 2. Upsert workflow registry row
  // -------------------------------------------------------------------------
  await supabase
    .from('workflows')
    .insert({
      name: 'lead-score',
      trigger_type: 'event',
      category: 'crm',
      cron_expression: null,
      status: 'Active',
      is_paused: false,
    })
    .onConflict('name')
    .ignore()

  const { data: workflowRow } = await supabase
    .from('workflows')
    .select('id')
    .eq('name', 'lead-score')
    .single()

  const workflowId: string | undefined = workflowRow?.id

  // -------------------------------------------------------------------------
  // 3. Open a workflow_run row with status = 'Running'
  // -------------------------------------------------------------------------
  let runId: string | undefined

  if (workflowId) {
    const { data: runRow } = await supabase
      .from('workflow_runs')
      .insert({
        workflow_id: workflowId,
        status: 'Running',
        trigger_source: 'event',
        started_at: startedAt.toISOString(),
      })
      .select('id')
      .single()

    runId = runRow?.id
  }

  // -------------------------------------------------------------------------
  // Core logic
  // -------------------------------------------------------------------------
  try {
    // -----------------------------------------------------------------------
    // 4. Load scoring configuration from settings (reserved for future
    //    per-criteria weight overrides stored in settings table)
    //    Currently uses hardcoded defaults; settings rows can override later.
    // -----------------------------------------------------------------------
    // No dynamic settings needed in this version — scoring weights are
    // defined as constants above. This step is kept as a hook for future
    // configurability via the settings table.

    // -----------------------------------------------------------------------
    // 5. Dequeue up to 20 messages from the `lead-score` queue
    // -----------------------------------------------------------------------
    const { data: messages } = await supabase.rpc('pgmq_read', {
      queue_name: 'lead-score',
      vt: 60,
      qty: 20,
    }) as { data: PgmqMessage<LeadScoreMessage>[] | null }

    let processedCount = 0
    let failedCount = 0

    // -----------------------------------------------------------------------
    // 6. For each message: fetch lead, compute score, UPDATE leads
    // -----------------------------------------------------------------------
    for (const msg of messages ?? []) {
      const { lead_id } = msg.message

      try {
        // Fetch the lead record
        const { data: lead, error: fetchError } = await supabase
          .from('leads')
          .select('id, email, country, business_name, enquiry_count, status')
          .eq('id', lead_id)
          .single()

        if (fetchError || !lead) {
          console.error(
            `[lead-score] Lead ${lead_id} not found or fetch error:`,
            fetchError?.message ?? 'no data',
          )
          // Ack and skip — the lead may have been deleted
          await supabase.rpc('pgmq_delete', {
            queue_name: 'lead-score',
            msg_id: msg.msg_id,
          })
          failedCount++
          continue
        }

        // Compute score and breakdown
        const { score, breakdown } = computeLeadScore(lead as LeadRow)

        // Update the lead record
        const { error: updateError } = await supabase
          .from('leads')
          .update({
            score,
            score_breakdown: breakdown,
            updated_at: new Date().toISOString(),
          })
          .eq('id', lead_id)

        if (updateError) {
          console.error(
            `[lead-score] Failed to update score for lead ${lead_id}:`,
            updateError.message,
          )
          // Do not ack — allow retry on next invocation
          failedCount++
          continue
        }

        processedCount++
      } catch (msgErr) {
        const errMsg = msgErr instanceof Error ? msgErr.message : String(msgErr)
        console.error(`[lead-score] Unexpected error processing lead ${lead_id}:`, errMsg)
        failedCount++
        // Fall through to ack so a bad message does not block the queue
      }

      // Ack the message
      await supabase.rpc('pgmq_delete', {
        queue_name: 'lead-score',
        msg_id: msg.msg_id,
      })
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
      JSON.stringify({ ok: true, processedCount, failedCount, durationMs }),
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
      { status: 500, headers: { 'Content-Type': 'application/json' } },
    )
  }
})
