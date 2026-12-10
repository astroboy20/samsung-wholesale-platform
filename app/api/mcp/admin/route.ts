/**
 * POST /api/mcp/admin
 *
 * Authenticated Admin MCP endpoint.
 * Requires a valid Supabase admin JWT in the Authorization header:
 *   Authorization: Bearer <admin_jwt>
 *
 * Exposes four tools:
 *   update_inventory        — adjust device quantity and status
 *   update_lead_status      — transition a lead through its lifecycle
 *   trigger_content_batch   — enqueue a topic-discovery workflow run
 *   get_analytics_summary   — return aggregated metrics for a date range
 *
 * Features:
 *   - Bearer-token authentication via supabase.auth.getUser(token)
 *   - Admin role validation via admin_users table lookup
 *   - Per-tool permission check via checkPermission / ROLE_PERMISSIONS
 *   - Zod input validation per tool
 *   - All invocations logged to mcp_tool_logs (best-effort)
 *
 * Requirements: 12.3, 12.4, 12.5
 */

import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createHash } from 'crypto'
import { createClient } from '@supabase/supabase-js'
import { createServerClient } from '@/lib/supabase/server'
import { checkPermission, type AdminRole, type Permission } from '@/lib/admin-auth'

// ---------------------------------------------------------------------------
// Auth — validate Bearer token then verify admin identity
// ---------------------------------------------------------------------------

function extractBearerToken(request: NextRequest): string | null {
  const header = request.headers.get('authorization') ?? ''
  const match = header.match(/^Bearer\s+(.+)$/i)
  return match ? match[1] : null
}

interface AuthUser {
  id: string
  email: string | undefined
}

interface AdminUser {
  id: string
  role: AdminRole
  email: string | undefined
}

/**
 * Validates the Bearer token and returns the Supabase auth user.
 */
async function validateBearerToken(token: string): Promise<AuthUser | null> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

  if (!supabaseUrl || !anonKey) return null

  const anonClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  })

  const { data, error } = await anonClient.auth.getUser(token)
  if (error || !data.user) return null

  return { id: data.user.id, email: data.user.email }
}

/**
 * Looks up the admin_users record for the authenticated user.
 * Returns null if the user is not an active admin.
 */
async function getAdminUser(authUserId: string, authEmail: string | undefined): Promise<AdminUser | null> {
  const supabase = createServerClient()
  const { data } = await supabase
    .from('admin_users')
    .select('id, role, email')
    .eq('auth_id', authUserId)
    .eq('is_active', true)
    .single()

  if (!data) return null

  return {
    id: data.id as string,
    role: data.role as AdminRole,
    email: (data.email as string | undefined) ?? authEmail,
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function hashInput(input: unknown): string {
  return createHash('sha256').update(JSON.stringify(input)).digest('hex')
}

/** Best-effort log to mcp_tool_logs — never throws. */
async function logInvocation(params: {
  toolName: string
  identity: string
  inputHash: string
  outcome: 'success' | 'error' | 'validation_error' | 'unauthorized'
  httpStatus: number
}): Promise<void> {
  try {
    const supabase = createServerClient()
    await supabase.from('mcp_tool_logs').insert({
      tool_name: params.toolName,
      identity: params.identity,
      input_hash: params.inputHash,
      outcome: params.outcome,
      http_status: params.httpStatus,
    })
  } catch {
    // Non-blocking — log failure must not affect the response
  }
}

// ---------------------------------------------------------------------------
// Tool input schemas
// ---------------------------------------------------------------------------

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/

const updateInventorySchema = z.object({
  device_id: z.string().regex(UUID_REGEX, 'device_id must be a valid UUID'),
  quantity_delta: z
    .number()
    .int('quantity_delta must be an integer')
    .refine((n) => n !== 0, 'quantity_delta must be non-zero'),
  reason: z.string().min(1, 'reason is required'),
})

const LEAD_STATUSES = [
  'New',
  'In Review',
  'Qualified',
  'Nurturing',
  'Converted',
  'Lost',
] as const

const updateLeadStatusSchema = z.object({
  lead_id: z.string().regex(UUID_REGEX, 'lead_id must be a valid UUID'),
  new_status: z.enum(LEAD_STATUSES, {
    errorMap: () => ({
      message: `new_status must be one of: ${LEAD_STATUSES.join(', ')}`,
    }),
  }),
})

const triggerContentBatchSchema = z.object({
  seed_keywords: z
    .array(z.string().min(1, 'each keyword must be non-empty'))
    .min(1, 'seed_keywords must have at least 1 item')
    .max(10, 'seed_keywords must have at most 10 items'),
})

const getAnalyticsSummarySchema = z.object({
  date_from: z.string().regex(ISO_DATE_REGEX, 'date_from must be in YYYY-MM-DD format'),
  date_to: z.string().regex(ISO_DATE_REGEX, 'date_to must be in YYYY-MM-DD format'),
})

// ---------------------------------------------------------------------------
// Tool result type
// ---------------------------------------------------------------------------

type ToolResult =
  | { data: unknown; status: 200 | 201 }
  | {
      error: string
      message: string
      fields?: Record<string, string[]>
      status: 400 | 403 | 404 | 422 | 500
    }

// ---------------------------------------------------------------------------
// Tool: update_inventory
// ---------------------------------------------------------------------------

async function handleUpdateInventory(
  input: unknown,
  adminUser: AdminUser
): Promise<ToolResult> {
  // Permission check
  if (!checkPermission(adminUser.role, 'inventory:write')) {
    return {
      error: 'forbidden',
      message: `Role '${adminUser.role}' does not have inventory:write permission`,
      status: 403,
    }
  }

  const parsed = updateInventorySchema.safeParse(input)
  if (!parsed.success) {
    return {
      error: 'validation_error',
      message: 'Input validation failed',
      fields: parsed.error.flatten().fieldErrors as Record<string, string[]>,
      status: 400,
    }
  }

  const { device_id, quantity_delta, reason } = parsed.data
  const supabase = createServerClient()

  // Fetch device
  const { data: device, error: deviceError } = await supabase
    .from('devices')
    .select('id, quantity_available, status')
    .eq('id', device_id)
    .single()

  if (deviceError || !device) {
    return { error: 'not_found', message: 'Device not found', status: 404 }
  }

  const new_quantity = (device.quantity_available as number) + quantity_delta

  if (new_quantity < 0) {
    return {
      error: 'unprocessable',
      message: `Insufficient stock: current quantity is ${device.quantity_available}, delta ${quantity_delta} would result in ${new_quantity}`,
      status: 422,
    }
  }

  // Fetch low_stock_threshold from settings
  let lowStockThreshold = 10
  try {
    const { data: settingRow } = await supabase
      .from('settings')
      .select('value')
      .eq('key', 'low_stock_threshold')
      .single()
    if (settingRow?.value !== undefined && settingRow.value !== null) {
      const parsed = Number(settingRow.value)
      if (!isNaN(parsed)) lowStockThreshold = parsed
    }
  } catch {
    // Use default
  }

  // Determine new status
  let newStatus: string
  if (new_quantity === 0) {
    newStatus = 'Out of Stock'
  } else if (new_quantity <= lowStockThreshold) {
    newStatus = 'Low Stock'
  } else {
    newStatus = 'Active'
  }

  // Update device
  const { error: updateError } = await supabase
    .from('devices')
    .update({ quantity_available: new_quantity, status: newStatus })
    .eq('id', device_id)

  if (updateError) {
    console.error('[MCP admin] update_inventory device update error:', updateError.message)
    return { error: 'internal_error', message: 'Failed to update device inventory', status: 500 }
  }

  // Insert stock_movements row
  const { error: movementError } = await supabase.from('stock_movements').insert({
    device_id,
    movement_type: 'adjustment',
    quantity_delta,
    reason,
    reference_id: null,
    reference_type: 'mcp_admin',
  })

  if (movementError) {
    console.error('[MCP admin] update_inventory stock_movements insert error:', movementError.message)
    // Non-fatal — inventory was already updated
  }

  // Write audit log (best-effort)
  try {
    await supabase.from('audit_logs').insert({
      admin_id: adminUser.id,
      action_type: 'update',
      resource_type: 'device',
      resource_id: device_id,
      before_value: { quantity_available: device.quantity_available, status: device.status },
      after_value: { quantity_available: new_quantity, status: newStatus },
      ip_address: null,
    })
  } catch {
    // Non-blocking
  }

  return {
    data: { device_id, new_quantity, status: newStatus },
    status: 200,
  }
}

// ---------------------------------------------------------------------------
// Tool: update_lead_status
// ---------------------------------------------------------------------------

async function handleUpdateLeadStatus(
  input: unknown,
  adminUser: AdminUser
): Promise<ToolResult> {
  if (!checkPermission(adminUser.role, 'leads:write')) {
    return {
      error: 'forbidden',
      message: `Role '${adminUser.role}' does not have leads:write permission`,
      status: 403,
    }
  }

  const parsed = updateLeadStatusSchema.safeParse(input)
  if (!parsed.success) {
    return {
      error: 'validation_error',
      message: 'Input validation failed',
      fields: parsed.error.flatten().fieldErrors as Record<string, string[]>,
      status: 400,
    }
  }

  const { lead_id, new_status } = parsed.data
  const supabase = createServerClient()

  // Fetch lead
  const { data: lead, error: leadError } = await supabase
    .from('leads')
    .select('id, status')
    .eq('id', lead_id)
    .single()

  if (leadError || !lead) {
    return { error: 'not_found', message: 'Lead not found', status: 404 }
  }

  const previous_status = lead.status as string

  if (previous_status === new_status) {
    return {
      error: 'unprocessable',
      message: `Lead is already in '${new_status}' status`,
      status: 422,
    }
  }

  const now = new Date().toISOString()

  // Update lead
  const { error: updateError } = await supabase
    .from('leads')
    .update({ status: new_status, last_activity_at: now, updated_at: now })
    .eq('id', lead_id)

  if (updateError) {
    console.error('[MCP admin] update_lead_status update error:', updateError.message)
    return { error: 'internal_error', message: 'Failed to update lead status', status: 500 }
  }

  // Insert lead_status_history row
  const { error: historyError } = await supabase.from('lead_status_history').insert({
    lead_id,
    previous_status,
    new_status,
    changed_by: adminUser.id,
    changed_at: now,
  })

  if (historyError) {
    console.error('[MCP admin] update_lead_status history insert error:', historyError.message)
    // Non-fatal
  }

  // Write audit log (best-effort)
  try {
    await supabase.from('audit_logs').insert({
      admin_id: adminUser.id,
      action_type: 'update',
      resource_type: 'lead',
      resource_id: lead_id,
      before_value: { status: previous_status },
      after_value: { status: new_status },
      ip_address: null,
    })
  } catch {
    // Non-blocking
  }

  return {
    data: { lead_id, previous_status, new_status, changed_at: now },
    status: 200,
  }
}

// ---------------------------------------------------------------------------
// Tool: trigger_content_batch
// ---------------------------------------------------------------------------

async function handleTriggerContentBatch(
  input: unknown,
  adminUser: AdminUser
): Promise<ToolResult> {
  if (!checkPermission(adminUser.role, 'content:write')) {
    return {
      error: 'forbidden',
      message: `Role '${adminUser.role}' does not have content:write permission`,
      status: 403,
    }
  }

  const parsed = triggerContentBatchSchema.safeParse(input)
  if (!parsed.success) {
    return {
      error: 'validation_error',
      message: 'Input validation failed',
      fields: parsed.error.flatten().fieldErrors as Record<string, string[]>,
      status: 400,
    }
  }

  const { seed_keywords } = parsed.data
  const supabase = createServerClient()

  // Find the topic-discovery workflow
  const { data: workflow, error: workflowError } = await supabase
    .from('workflows')
    .select('id')
    .eq('name', 'topic-discovery')
    .single()

  if (workflowError || !workflow) {
    return {
      error: 'not_found',
      message: "Workflow 'topic-discovery' not found",
      status: 404,
    }
  }

  // Insert workflow_runs row
  const { data: workflowRun, error: runError } = await supabase
    .from('workflow_runs')
    .insert({
      workflow_id: workflow.id,
      status: 'Queued',
      trigger_source: 'manual',
      started_at: new Date().toISOString(),
    })
    .select('id')
    .single()

  if (runError || !workflowRun) {
    console.error('[MCP admin] trigger_content_batch workflow_runs insert error:', runError?.message)
    return { error: 'internal_error', message: 'Failed to queue content batch', status: 500 }
  }

  // Best-effort: enqueue via pgmq
  try {
    await supabase.rpc('pgmq_send', {
      queue_name: 'content-batch',
      msg: { seed_keywords, triggered_by: adminUser.id },
    })
  } catch {
    // Non-fatal — workflow_run was already created
  }

  // Write audit log (best-effort)
  try {
    await supabase.from('audit_logs').insert({
      admin_id: adminUser.id,
      action_type: 'create',
      resource_type: 'workflow_run',
      resource_id: workflowRun.id as string,
      before_value: null,
      after_value: { seed_keywords, workflow: 'topic-discovery', status: 'Queued' },
      ip_address: null,
    })
  } catch {
    // Non-blocking
  }

  return {
    data: { queued: true, seed_keywords, workflow_run_id: workflowRun.id },
    status: 200,
  }
}

// ---------------------------------------------------------------------------
// Tool: get_analytics_summary
// ---------------------------------------------------------------------------

async function handleGetAnalyticsSummary(
  input: unknown,
  adminUser: AdminUser
): Promise<ToolResult> {
  if (!checkPermission(adminUser.role, 'analytics:read')) {
    return {
      error: 'forbidden',
      message: `Role '${adminUser.role}' does not have analytics:read permission`,
      status: 403,
    }
  }

  const parsed = getAnalyticsSummarySchema.safeParse(input)
  if (!parsed.success) {
    return {
      error: 'validation_error',
      message: 'Input validation failed',
      fields: parsed.error.flatten().fieldErrors as Record<string, string[]>,
      status: 400,
    }
  }

  const { date_from, date_to } = parsed.data

  if (date_from > date_to) {
    return {
      error: 'validation_error',
      message: 'date_from must be on or before date_to',
      fields: { date_from: ['date_from must be on or before date_to'] },
      status: 400,
    }
  }

  const date_from_iso = `${date_from}T00:00:00.000Z`
  const date_to_iso = `${date_to}T23:59:59.999Z`

  const supabase = createServerClient()

  const [enquiriesRes, ordersRes, quotationsRes, leadsRes, articlesRes] = await Promise.all([
    // 1. enquiries count
    supabase
      .from('enquiries')
      .select('id', { count: 'exact', head: true })
      .gte('submitted_at', date_from_iso)
      .lte('submitted_at', date_to_iso),

    // 2. orders count + sum
    supabase
      .from('orders')
      .select('order_total_ngn')
      .gte('created_at', date_from_iso)
      .lte('created_at', date_to_iso)
      .not('status', 'in', '("Cancelled")'),

    // 3. quotations count
    supabase
      .from('quotations')
      .select('id', { count: 'exact', head: true })
      .gte('created_at', date_from_iso)
      .lte('created_at', date_to_iso),

    // 4. leads count
    supabase
      .from('leads')
      .select('id', { count: 'exact', head: true })
      .gte('created_at', date_from_iso)
      .lte('created_at', date_to_iso),

    // 5. published articles (total, not date-filtered)
    supabase
      .from('articles')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'Published'),
  ])

  // Log errors but degrade gracefully
  const queryErrors = [
    ['enquiries', enquiriesRes],
    ['orders', ordersRes],
    ['quotations', quotationsRes],
    ['leads', leadsRes],
    ['articles', articlesRes],
  ] as const

  for (const [name, res] of queryErrors) {
    if (res.error) {
      console.error(`[MCP admin] get_analytics_summary query error (${name}):`, res.error.message)
    }
  }

  const orderRows = (ordersRes.data ?? []) as Array<{ order_total_ngn: number | null }>
  const ordersTotal = orderRows.length
  const ordersTotalValueNgn = orderRows.reduce(
    (sum, row) => sum + (row.order_total_ngn ?? 0),
    0
  )

  return {
    data: {
      date_from,
      date_to,
      enquiries: { total: enquiriesRes.count ?? 0 },
      orders: { total: ordersTotal, total_value_ngn: ordersTotalValueNgn },
      quotations: { total: quotationsRes.count ?? 0 },
      leads: { total: leadsRes.count ?? 0 },
      content: { published_articles: articlesRes.count ?? 0 },
    },
    status: 200,
  }
}

// ---------------------------------------------------------------------------
// Request body schema
// ---------------------------------------------------------------------------

const requestBodySchema = z.object({
  tool: z.string().min(1, 'tool is required'),
  input: z.unknown().default({}),
})

// ---------------------------------------------------------------------------
// Tool registry with required permissions
// ---------------------------------------------------------------------------

type ToolHandler = (input: unknown, adminUser: AdminUser) => Promise<ToolResult>

const TOOL_PERMISSIONS: Record<string, Permission> = {
  update_inventory: 'inventory:write',
  update_lead_status: 'leads:write',
  trigger_content_batch: 'content:write',
  get_analytics_summary: 'analytics:read',
}

const TOOLS: Record<string, ToolHandler> = {
  update_inventory: handleUpdateInventory,
  update_lead_status: handleUpdateLeadStatus,
  trigger_content_batch: handleTriggerContentBatch,
  get_analytics_summary: handleGetAnalyticsSummary,
}

// ---------------------------------------------------------------------------
// Route handler
// ---------------------------------------------------------------------------

export async function POST(request: NextRequest) {
  // -------------------------------------------------------------------------
  // 1. Extract and validate Bearer token
  // -------------------------------------------------------------------------
  const token = extractBearerToken(request)

  if (!token) {
    await logInvocation({
      toolName: 'unknown',
      identity: 'unauthenticated',
      inputHash: '',
      outcome: 'unauthorized',
      httpStatus: 401,
    })
    return NextResponse.json(
      { error: 'unauthorized', message: 'Authorization: Bearer <token> header is required' },
      { status: 401 }
    )
  }

  const authUser = await validateBearerToken(token)

  if (!authUser) {
    await logInvocation({
      toolName: 'unknown',
      identity: 'invalid_token',
      inputHash: '',
      outcome: 'unauthorized',
      httpStatus: 401,
    })
    return NextResponse.json(
      { error: 'unauthorized', message: 'Invalid or expired token' },
      { status: 401 }
    )
  }

  // -------------------------------------------------------------------------
  // 2. Verify admin identity
  // -------------------------------------------------------------------------
  const adminUser = await getAdminUser(authUser.id, authUser.email)

  if (!adminUser) {
    const identity = authUser.email ?? authUser.id
    await logInvocation({
      toolName: 'unknown',
      identity,
      inputHash: '',
      outcome: 'unauthorized',
      httpStatus: 403,
    })
    return NextResponse.json(
      { error: 'forbidden', message: 'Your account does not have admin access or is inactive' },
      { status: 403 }
    )
  }

  const identity = adminUser.email ?? authUser.id

  // -------------------------------------------------------------------------
  // 3. Parse request body
  // -------------------------------------------------------------------------
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const bodyParsed = requestBodySchema.safeParse(body)
  if (!bodyParsed.success) {
    return NextResponse.json(
      {
        error: 'validation_error',
        message: 'Request must include a "tool" field',
        fields: bodyParsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    )
  }

  const { tool, input } = bodyParsed.data
  const inputHash = hashInput(input)

  // -------------------------------------------------------------------------
  // 4. Tool dispatch
  // -------------------------------------------------------------------------
  const handler = TOOLS[tool]
  if (!handler) {
    await logInvocation({ toolName: tool, identity, inputHash, outcome: 'error', httpStatus: 404 })
    return NextResponse.json(
      { error: 'unknown_tool', message: `Unknown tool: "${tool}"` },
      { status: 404 }
    )
  }

  // -------------------------------------------------------------------------
  // 5. Execute tool
  // -------------------------------------------------------------------------
  const result = await handler(input, adminUser)

  // -------------------------------------------------------------------------
  // 6. Log and return
  // -------------------------------------------------------------------------
  if ('error' in result) {
    const outcome: 'success' | 'error' | 'validation_error' | 'unauthorized' =
      result.error === 'validation_error'
        ? 'validation_error'
        : result.status === 403
        ? 'unauthorized'
        : 'error'

    await logInvocation({ toolName: tool, identity, inputHash, outcome, httpStatus: result.status })

    if (result.error === 'validation_error' && result.fields) {
      return NextResponse.json(
        { error: 'validation_error', message: result.message, fields: result.fields },
        { status: 400 }
      )
    }

    return NextResponse.json(
      { error: result.error, message: result.message },
      { status: result.status }
    )
  }

  await logInvocation({ toolName: tool, identity, inputHash, outcome: 'success', httpStatus: result.status })
  return NextResponse.json(result.data, { status: result.status })
}
