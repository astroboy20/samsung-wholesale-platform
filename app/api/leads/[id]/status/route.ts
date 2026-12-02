import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createServerClient, createAnonServerClient } from '@/lib/supabase/server'
import { requirePermission } from '@/lib/admin-auth'

/**
 * POST /api/leads/[id]/status
 *
 * Updates a lead's status, records the change in lead_status_history,
 * and writes an audit log entry.
 *
 * Request body:
 *   new_status — one of the allowed lead status values
 *   notes      — optional note about the status change
 *
 * Requirements: 6.4, 14.5
 */

const LEAD_STATUSES = [
  'New',
  'In Review',
  'Qualified',
  'Nurturing',
  'Converted',
  'Lost',
] as const

const bodySchema = z.object({
  new_status: z.enum(LEAD_STATUSES, {
    message: `Status must be one of: ${LEAD_STATUSES.join(', ')}`,
  }),
  notes: z.string().optional(),
})

interface RouteContext {
  params: Promise<{ id: string }>
}

export async function POST(request: NextRequest, context: RouteContext) {
  // Auth guard — requires leads:write permission
  const denied = await requirePermission('leads:write')(request)
  if (denied) return denied

  const { id: leadId } = await context.params

  // Validate UUID format
  const uuidRegex =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  if (!uuidRegex.test(leadId)) {
    return NextResponse.json({ error: 'Invalid lead ID' }, { status: 400 })
  }

  // Parse request body
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const parsed = bodySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', details: parsed.error.flatten().fieldErrors },
      { status: 422 }
    )
  }

  const { new_status } = parsed.data
  const supabase = createServerClient()

  // Fetch the current lead to verify it exists and to get the previous status
  const { data: lead, error: fetchError } = await supabase
    .from('leads')
    .select('id, status, full_name, business_name, email')
    .eq('id', leadId)
    .single()

  if (fetchError || !lead) {
    return NextResponse.json({ error: 'Lead not found' }, { status: 404 })
  }

  const previous_status = lead.status

  // No-op if status is not changing
  if (previous_status === new_status) {
    return NextResponse.json(
      { error: `Lead is already in '${new_status}' status` },
      { status: 422 }
    )
  }

  // Resolve the acting admin user
  let adminId: string | null = null
  try {
    const anonClient = await createAnonServerClient()
    const {
      data: { user },
    } = await anonClient.auth.getUser()
    if (user) {
      const { data: adminUser } = await supabase
        .from('admin_users')
        .select('id')
        .eq('auth_id', user.id)
        .single()
      if (adminUser) adminId = adminUser.id
    }
  } catch {
    // Non-blocking — proceed without admin ID
  }

  // UPDATE the lead status and last_activity_at
  const { error: updateError } = await supabase
    .from('leads')
    .update({
      status: new_status,
      last_activity_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', leadId)

  if (updateError) {
    console.error('[POST /api/leads/[id]/status] Update error:', updateError.message)
    return NextResponse.json({ error: 'Failed to update lead status' }, { status: 500 })
  }

  // INSERT lead_status_history row
  const { error: historyError } = await supabase
    .from('lead_status_history')
    .insert({
      lead_id: leadId,
      previous_status,
      new_status,
      changed_by: adminId,
      changed_at: new Date().toISOString(),
    })

  if (historyError) {
    // Log but do not fail the request — the status was already updated
    console.error(
      '[POST /api/leads/[id]/status] History insert error:',
      historyError.message
    )
  }

  // Write audit log (best-effort, non-blocking)
  try {
    const ip =
      request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
      request.headers.get('x-real-ip') ??
      null

    await supabase.from('audit_logs').insert({
      admin_id: adminId,
      action_type: 'update',
      resource_type: 'lead',
      resource_id: leadId,
      before_value: { status: previous_status },
      after_value: { status: new_status },
      ip_address: ip,
    })
  } catch {
    // Non-blocking — audit failure must not affect the response
  }

  return NextResponse.json({
    id: leadId,
    previous_status,
    new_status,
    changed_at: new Date().toISOString(),
  })
}
