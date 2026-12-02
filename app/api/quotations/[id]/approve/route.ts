import { NextRequest, NextResponse } from 'next/server'
import { createServerClient, createAnonServerClient } from '@/lib/supabase/server'
import { requirePermission } from '@/lib/admin-auth'

/**
 * POST /api/quotations/[id]/approve
 *
 * Approves a quotation that is in 'Draft' or 'Pending Approval' status.
 * Sets approved_by, transitions status to 'Approved', and writes an audit log.
 *
 * Requirements: 7.4
 */

// UUID validation regex
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Statuses that allow approval
const APPROVABLE_STATUSES = ['Draft', 'Pending Approval'] as const

interface RouteContext {
  params: Promise<{ id: string }>
}

export async function POST(request: NextRequest, context: RouteContext) {
  // Auth guard — requires quotations:approve permission (Approver + Super Admin only)
  const denied = await requirePermission('quotations:approve')(request)
  if (denied) return denied

  const { id } = await context.params

  // Validate UUID format
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: 'Invalid quotation ID' }, { status: 400 })
  }

  const supabase = createServerClient()

  // Fetch the quotation
  const { data: quotation, error: fetchError } = await supabase
    .from('quotations')
    .select('*')
    .eq('id', id)
    .single()

  if (fetchError || !quotation) {
    return NextResponse.json({ error: 'Quotation not found' }, { status: 404 })
  }

  // Reject if the quotation is not in an approvable status
  if (!APPROVABLE_STATUSES.includes(quotation.status as (typeof APPROVABLE_STATUSES)[number])) {
    return NextResponse.json(
      {
        error: `Cannot approve a quotation in '${quotation.status}' status. Only 'Draft' or 'Pending Approval' quotations can be approved.`,
      },
      { status: 422 }
    )
  }

  const previousStatus = quotation.status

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

  // Update the quotation: set approved_by, status = 'Approved', updated_at = now()
  const { data: updated, error: updateError } = await supabase
    .from('quotations')
    .update({
      approved_by: adminId,
      status: 'Approved',
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .select('*')
    .single()

  if (updateError || !updated) {
    console.error('[POST /api/quotations/[id]/approve] Update error:', updateError?.message)
    return NextResponse.json({ error: 'Failed to approve quotation' }, { status: 500 })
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
      resource_type: 'quotation',
      resource_id: id,
      before_value: { status: previousStatus, approved_by: null },
      after_value: { status: 'Approved', approved_by: adminId },
      ip_address: ip,
    })
  } catch {
    // Non-blocking — audit failure must not affect the response
  }

  return NextResponse.json(updated)
}
