import { NextRequest, NextResponse } from 'next/server'
import { createServerClient, createAnonServerClient } from '@/lib/supabase/server'
import { requirePermission } from '@/lib/admin-auth'

/**
 * POST /api/automation/workflows/[id]/trigger
 *
 * Manually triggers a workflow by:
 *   1. Verifying the caller has 'workflows:write' permission (Editor or Super Admin).
 *   2. Looking up the workflow by ID and confirming it exists and is not Disabled.
 *   3. Invoking the corresponding Supabase Edge Function named after the workflow.
 *   4. Inserting a workflow_runs row with trigger_source = 'manual'.
 *
 * Requirements: 13.3
 */

interface RouteParams {
  params: Promise<{ id: string }>
}

export async function POST(request: NextRequest, { params }: RouteParams) {
  // Check permission — Editor+ can trigger workflows
  const denied = await requirePermission('workflows:write')(request)
  if (denied) return denied

  const { id: workflowId } = await params

  // Basic UUID validation
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  if (!UUID_RE.test(workflowId)) {
    return NextResponse.json({ error: 'Invalid workflow ID' }, { status: 400 })
  }

  const supabase = createServerClient()

  // Resolve the authenticated admin user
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
    // Non-blocking — continue without adminId
  }

  // Look up the workflow
  const { data: workflow, error: wfError } = await supabase
    .from('workflows')
    .select('id, name, status, is_paused')
    .eq('id', workflowId)
    .single()

  if (wfError || !workflow) {
    return NextResponse.json({ error: 'Workflow not found' }, { status: 404 })
  }

  if (workflow.status === 'Disabled') {
    return NextResponse.json(
      { error: 'Cannot trigger a disabled workflow' },
      { status: 422 }
    )
  }

  if (workflow.is_paused) {
    return NextResponse.json(
      { error: 'Cannot trigger a paused workflow — resume it first via Emergency Stop release' },
      { status: 422 }
    )
  }

  // Insert a workflow_runs row immediately (status = 'Running')
  const { data: run, error: runInsertError } = await supabase
    .from('workflow_runs')
    .insert({
      workflow_id: workflowId,
      status: 'Running',
      trigger_source: 'manual',
      started_at: new Date().toISOString(),
    })
    .select('id')
    .single()

  if (runInsertError || !run) {
    console.error(
      '[POST /api/automation/workflows/[id]/trigger] run insert error:',
      runInsertError?.message
    )
    return NextResponse.json({ error: 'Failed to record workflow run' }, { status: 500 })
  }

  // Invoke the corresponding Edge Function (named after the workflow).
  // The Edge Function is responsible for updating workflow_runs.status on
  // completion or failure. We fire-and-forget here so the HTTP response is
  // fast — the caller polls /api/automation/workflows for updated status.
  try {
    const { error: invokeError } = await supabase.functions.invoke(workflow.name, {
      body: {
        workflow_run_id: run.id,
        trigger_source: 'manual',
        triggered_by_admin: adminId,
      },
    })

    if (invokeError) {
      // Update the run to Failed so the UI surfaces it immediately
      await supabase
        .from('workflow_runs')
        .update({
          status: 'Failed',
          error_message: invokeError.message ?? 'Edge Function invocation failed',
          completed_at: new Date().toISOString(),
        })
        .eq('id', run.id)

      console.error(
        `[POST /api/automation/workflows/${workflowId}/trigger] Edge Function error:`,
        invokeError.message
      )

      return NextResponse.json(
        {
          error: 'Workflow triggered but the Edge Function returned an error',
          details: invokeError.message,
          run_id: run.id,
        },
        { status: 502 }
      )
    }
  } catch (err) {
    // Edge Function may not exist in this environment — log and continue.
    // The run row remains in 'Running' state so admins can inspect it.
    console.warn(
      `[POST /api/automation/workflows/${workflowId}/trigger] Could not invoke Edge Function '${workflow.name}':`,
      err
    )
  }

  return NextResponse.json(
    {
      success: true,
      workflow_id: workflowId,
      workflow_name: workflow.name,
      run_id: run.id,
      trigger_source: 'manual',
    },
    { status: 200 }
  )
}
