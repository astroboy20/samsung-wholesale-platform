import { NextRequest, NextResponse } from 'next/server'
import { createServerClient, createAnonServerClient } from '@/lib/supabase/server'
import { requirePermission } from '@/lib/admin-auth'

/**
 * POST /api/automation/workflows/[id]/trigger
 *
 * Manually triggers a workflow by:
 *   1. Verifying the caller has 'workflows:write' permission (Editor or Super Admin).
 *   2. Looking up the workflow by ID and confirming it exists and is not Disabled.
 *   3. Dispatching the workflow to its execution path:
 *
 *       Edge Function-backed workflows (invoked via supabase.functions.invoke):
 *         stock-sync, enquiry-confirmation, lead-score, follow-up-emailer,
 *         dispatch-emailer, quotation-expiry, analytics-aggregate,
 *         workflow-run-cleanup
 *
 *       In-process workflows (no Edge Function exists for these):
 *         sheet-stock-sync   → runSheetInventorySync(adminId)
 *         mcp-logs-cleanup   → cleanup_mcp_tool_logs() SQL function
 *         sitemap-rebuild    → on-demand revalidation of the sitemap routes
 *
 *       External-endpoint workflows (must be triggered via their cron endpoint
 *       or their admin UI, not this route):
 *         content-discovery → POST /api/content-jobs/weekly (Content Studio)
 *         topic-discovery   → same as above
 *
 *   4. Inserting a workflow_runs row with trigger_source = 'manual' and
 *      closing it as Completed/Failed for the in-process paths.
 *
 * Requirements: 13.3
 */

/** Workflows executed by a Supabase Edge Function of the same name. */
const EDGE_BACKED_WORKFLOWS = new Set([
  'stock-sync',
  'enquiry-confirmation',
  'lead-score',
  'follow-up-emailer',
  'dispatch-emailer',
  'quotation-expiry',
  'analytics-aggregate',
  'workflow-run-cleanup',
])

/** Workflows that run inside this Next.js process when triggered manually. */
const IN_PROCESS_WORKFLOWS = new Set([
  'sheet-stock-sync',
  'mcp-logs-cleanup',
  'sitemap-rebuild',
])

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

  // -------------------------------------------------------------------------
  // Dispatch: choose the execution path for this workflow
  // -------------------------------------------------------------------------
  const name = workflow.name

  // In-process workflows — run them now and close the run row directly
  if (IN_PROCESS_WORKFLOWS.has(name)) {
    const startedAt = new Date()
    let runStatus: 'Completed' | 'Failed' = 'Completed'
    let errorMessage: string | null = null

    try {
      if (name === 'sheet-stock-sync') {
        const { runSheetInventorySync } = await import('@/lib/inventory/sheet-sync')
        const summary = await runSheetInventorySync(adminId)
        if (summary.errors.length > 0 || summary.conflicts.length > 0) {
          errorMessage = [
            ...summary.errors.map((e) => `row ${e.row}: ${e.reason}`),
            ...summary.conflicts.map((c) => `row ${c.row}: ${c.reason}`),
          ]
            .slice(0, 20)
            .join(' | ')
        }
      } else if (name === 'mcp-logs-cleanup') {
        await supabase.rpc('cleanup_mcp_tool_logs')
      } else if (name === 'sitemap-rebuild') {
        const appUrl = process.env.NEXT_PUBLIC_APP_URL
        const secret = process.env.NEXT_REVALIDATION_SECRET
        if (!appUrl || !secret) {
          throw new Error('NEXT_PUBLIC_APP_URL or NEXT_REVALIDATION_SECRET is not configured')
        }
        const baseUrl = appUrl.startsWith('http') ? appUrl : `https://${appUrl}`
        const res = await fetch(`${baseUrl}/api/revalidate`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-revalidation-secret': secret,
          },
          body: JSON.stringify({ paths: ['/sitemap.xml', '/wholesale-stock', '/blog'] }),
        })
        if (!res.ok) {
          throw new Error(`revalidation endpoint returned ${res.status}`)
        }
      }
    } catch (err) {
      runStatus = 'Failed'
      errorMessage = err instanceof Error ? err.message : String(err)
      console.error(
        `[POST /api/automation/workflows/${workflowId}/trigger] in-process run error:`,
        errorMessage
      )
    }

    const completedAt = new Date()
    await supabase
      .from('workflow_runs')
      .update({
        status: runStatus,
        error_message: errorMessage,
        duration_ms: completedAt.getTime() - startedAt.getTime(),
        completed_at: completedAt.toISOString(),
      })
      .eq('id', run.id)

    if (runStatus === 'Failed') {
      return NextResponse.json(
        {
          error: `Workflow '${name}' failed`,
          details: errorMessage ?? 'unknown error',
          run_id: run.id,
        },
        { status: 500 }
      )
    }

    return NextResponse.json(
      {
        success: true,
        workflow_id: workflowId,
        workflow_name: name,
        run_id: run.id,
        trigger_source: 'manual',
      },
      { status: 200 }
    )
  }

  // Content workflows — these only run from the Content Studio UI endpoint.
  // Delete the run row we just inserted (it was never real) and return 422
  // so callers know to redirect, without leaving a false 'Failed' run in history.
  if (name === 'content-discovery' || name === 'topic-discovery') {
    await supabase.from('workflow_runs').delete().eq('id', run.id)

    return NextResponse.json(
      {
        error: "This workflow must be triggered from Content Studio's 'Run discovery now' action",
        run_id: run.id,
      },
      { status: 422 }
    )
  }

  // Edge Function-backed workflows — invoke by name
  try {
    const { data: invokeData, error: invokeError } = await supabase.functions.invoke(name, {
      body: {
        workflow_run_id: run.id,
        triggered_by_admin: adminId,
        trigger_source: 'manual',
      },
    })

    if (invokeError) {
      // Extract the actual error body from the edge function response if available
      let edgeErrorMessage = invokeError.message ?? 'Edge Function invocation failed'
      try {
        // FunctionsHttpError exposes the response body via .context
        const context = (invokeError as unknown as { context?: Response }).context
        if (context && typeof context.json === 'function') {
          const body = await context.json() as { error?: string; message?: string }
          if (body?.error) edgeErrorMessage = body.error
          else if (body?.message) edgeErrorMessage = body.message
        }
      } catch {
        // best-effort — stick with the original message
      }

      await supabase
        .from('workflow_runs')
        .update({
          status: 'Failed',
          error_message: edgeErrorMessage,
          completed_at: new Date().toISOString(),
        })
        .eq('id', run.id)

      console.error(
        `[POST /api/automation/workflows/${workflowId}/trigger] Edge Function error:`,
        edgeErrorMessage
      )

      // Only hint at deployment when it looks like a 404 / not-found
      const missingDeployment =
        /not found|404|no function|deployed|unavailable/i.test(invokeError.message)
      const hint = missingDeployment
        ? ` — the Edge Function '${name}' may not be deployed to this Supabase project. Deploy it with: supabase functions deploy ${name}`
        : ''

      return NextResponse.json(
        {
          error: `Edge Function '${name}' returned an error`,
          details: `${edgeErrorMessage}${hint}`,
          run_id: run.id,
        },
        { status: 502 }
      )
    }

    // Edge function succeeded — it manages its own workflow_runs row internally,
    // so delete the duplicate 'Running' row we opened above.
    await supabase.from('workflow_runs').delete().eq('id', run.id)

    void invokeData // acknowledged
  } catch (err) {
    // Network-level failure (couldn't reach the function at all)
    console.warn(
      `[POST /api/automation/workflows/${workflowId}/trigger] Could not invoke Edge Function '${name}':`,
      err
    )
    await supabase
      .from('workflow_runs')
      .update({
        status: 'Failed',
        error_message: err instanceof Error ? err.message : String(err),
        completed_at: new Date().toISOString(),
      })
      .eq('id', run.id)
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
