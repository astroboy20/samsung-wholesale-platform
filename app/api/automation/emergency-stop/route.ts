import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createServerClient, createAnonServerClient } from '@/lib/supabase/server'
import { requirePermission } from '@/lib/admin-auth'

/**
 * POST /api/automation/emergency-stop
 *
 * Pauses all workflows simultaneously.
 *
 * Requirements:
 *   - Requires Super Admin role (workflows:emergency_stop permission).
 *   - Body must contain { confirm: true } as a deliberate confirmation step.
 *   - UPDATE all workflows.is_paused = true and status = 'Paused'.
 *   - INSERT a workflow_runs row for each workflow with
 *     status = 'Queued', trigger_source = 'manual' (represents the halt event).
 *   - Write a single audit_log entry capturing the before/after state.
 *
 * The design notes that any in-flight atomic operations (inventory reservation
 * writes) run inside database transactions and will complete before the next
 * scheduled trigger fires, satisfying requirement 13.5.
 *
 * Requirements: 13.4, 13.5
 */

const bodySchema = z.object({
  confirm: z.literal(true, {
    errorMap: () => ({
      message: 'Confirmation required: set confirm to true to proceed with Emergency Stop.',
    }),
  }),
})

export async function POST(request: NextRequest) {
  // Only Super Admin may invoke the emergency stop
  const denied = await requirePermission('workflows:emergency_stop')(request)
  if (denied) return denied

  // Parse and validate the confirmation body
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const parsed = bodySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Confirmation required', details: parsed.error.flatten().fieldErrors },
      { status: 422 }
    )
  }

  const supabase = createServerClient()

  // Resolve the authenticated admin user (for audit log)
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
    // Non-blocking
  }

  // Fetch all currently non-paused workflows before we change them
  const { data: activeWorkflows, error: fetchError } = await supabase
    .from('workflows')
    .select('id, name, status, is_paused')
    .eq('is_paused', false)

  if (fetchError) {
    console.error('[POST /api/automation/emergency-stop] fetch error:', fetchError.message)
    return NextResponse.json({ error: 'Failed to fetch workflows' }, { status: 500 })
  }

  const workflows = activeWorkflows ?? []

  // Pause all workflows atomically
  const { error: updateError } = await supabase
    .from('workflows')
    .update({ is_paused: true, status: 'Paused' })
    .eq('is_paused', false)

  if (updateError) {
    console.error('[POST /api/automation/emergency-stop] update error:', updateError.message)
    return NextResponse.json({ error: 'Failed to pause workflows' }, { status: 500 })
  }

  // Insert a workflow_runs halt record for each paused workflow
  const now = new Date().toISOString()
  const runRows = workflows.map((w) => ({
    workflow_id: w.id,
    status: 'Queued' as const,
    trigger_source: 'manual' as const,
    started_at: now,
    error_message: 'Halted by Emergency Stop',
  }))

  if (runRows.length > 0) {
    const { error: runsError } = await supabase.from('workflow_runs').insert(runRows)
    if (runsError) {
      // Log but do not fail — workflows are already paused
      console.error(
        '[POST /api/automation/emergency-stop] workflow_runs insert error:',
        runsError.message
      )
    }
  }

  // Write a single audit_log entry covering the emergency stop action
  const ip =
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    request.headers.get('x-real-ip') ??
    null

  try {
    await supabase.from('audit_logs').insert({
      admin_id: adminId,
      action_type: 'update',
      resource_type: 'workflows',
      resource_id: null,
      before_value: {
        paused_count: 0,
        affected_workflows: workflows.map((w) => ({
          id: w.id,
          name: w.name,
          previous_status: w.status,
        })),
      },
      after_value: {
        action: 'emergency_stop',
        paused_count: workflows.length,
        is_paused: true,
        status: 'Paused',
      },
      ip_address: ip,
    })
  } catch {
    // Non-blocking — audit log failure must not roll back the stop
  }

  return NextResponse.json({
    success: true,
    paused_count: workflows.length,
    paused_workflows: workflows.map((w) => ({ id: w.id, name: w.name })),
    message: `Emergency Stop activated — ${workflows.length} workflow(s) paused.`,
  })
}
