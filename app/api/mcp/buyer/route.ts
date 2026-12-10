/**
 * POST /api/mcp/buyer
 *
 * Authenticated Buyer MCP endpoint.
 * Requires a valid Supabase session token in the Authorization header:
 *   Authorization: Bearer <supabase-access-token>
 *
 * Exposes three tools:
 *   submit_enquiry        — creates a new enquiry + deduplicates lead
 *   get_quotation_status  — returns quotation status and summary by reference
 *   accept_quotation      — accepts a quotation via its accept_token
 *
 * Features:
 *   - Bearer-token authentication via supabase.auth.getUser(token)
 *   - Zod input validation per tool
 *   - All invocations logged to mcp_tool_logs (timestamp, identity, tool,
 *     input hash, outcome, http_status)
 *
 * Requirements: 12.2, 12.4, 12.5
 */

import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createHash } from 'crypto'
import { createClient } from '@supabase/supabase-js'
import { createServerClient } from '@/lib/supabase/server'

// ---------------------------------------------------------------------------
// Auth — validate Bearer token and return the authenticated user identity
// ---------------------------------------------------------------------------

/**
 * Extracts the Bearer token from the Authorization header.
 * Returns null if the header is absent or malformed.
 */
function extractBearerToken(request: NextRequest): string | null {
  const header = request.headers.get('authorization') ?? ''
  const match = header.match(/^Bearer\s+(.+)$/i)
  return match ? match[1] : null
}

/**
 * Validates the Bearer token using supabase.auth.getUser(token).
 * Returns the authenticated user's id and email on success, or null on failure.
 */
async function validateBearerToken(
  token: string
): Promise<{ id: string; email: string | undefined } | null> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

  if (!supabaseUrl || !anonKey) return null

  // Use the anon client with the token to validate the session
  const anonClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  })

  const { data, error } = await anonClient.auth.getUser(token)

  if (error || !data.user) return null

  return { id: data.user.id, email: data.user.email }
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

const deviceLineSchema = z.object({
  model: z.string().min(1, 'model is required'),
  storage: z.string().min(1, 'storage is required'),
  quantity: z.number().int().min(1, 'quantity must be at least 1'),
  grade_preference: z.string().optional().default('Any grade'),
})

const submitEnquirySchema = z.object({
  full_name: z.string().min(1, 'full_name is required'),
  business_name: z.string().min(1, 'business_name is required'),
  email: z.string().email('A valid email is required'),
  phone: z.string().optional(),
  country: z.string().min(1, 'country is required'),
  delivery_destination: z.string().optional(),
  device_lines: z
    .array(deviceLineSchema)
    .min(1, 'At least one device line is required'),
  notes: z.string().optional(),
})

const getQuotationStatusSchema = z.object({
  reference: z
    .string()
    .min(1, 'reference is required')
    .regex(/^QT-\d{8}-[0-9a-f]{4}$/i, 'reference must be in format QT-YYYYMMDD-xxxx'),
})

const acceptQuotationSchema = z.object({
  accept_token: z.string().min(1, 'accept_token is required'),
})

// ---------------------------------------------------------------------------
// Tool handlers
// ---------------------------------------------------------------------------

type ToolResult =
  | { data: unknown; status: 200 | 201 }
  | { error: string; message: string; fields?: Record<string, string[]>; status: 400 | 401 | 404 | 422 | 500 }

// ---------------------------------------------------------------------------
// submit_enquiry
// ---------------------------------------------------------------------------

async function handleSubmitEnquiry(
  input: unknown,
  _userId: string,
  _userEmail: string | undefined
): Promise<ToolResult> {
  const parsed = submitEnquirySchema.safeParse(input)
  if (!parsed.success) {
    return {
      error: 'validation_error',
      message: 'Input validation failed',
      fields: parsed.error.flatten().fieldErrors as Record<string, string[]>,
      status: 400,
    }
  }

  const data = parsed.data
  const supabase = createServerClient()

  // Upsert lead — deduplicate by lower(email)
  const { data: existingLeads, error: leadLookupError } = await supabase
    .from('leads')
    .select('id, enquiry_count')
    .ilike('email', data.email)
    .limit(1)

  if (leadLookupError) {
    console.error('[MCP buyer] submit_enquiry lead lookup error:', leadLookupError.message)
    return { error: 'internal_error', message: 'Failed to process enquiry', status: 500 }
  }

  let leadId: string

  if (existingLeads && existingLeads.length > 0) {
    const existing = existingLeads[0]
    const { error: updateError } = await supabase
      .from('leads')
      .update({
        last_activity_at: new Date().toISOString(),
        enquiry_count: (existing.enquiry_count ?? 0) + 1,
        full_name: data.full_name,
        business_name: data.business_name,
        phone: data.phone ?? null,
        country: data.country,
        updated_at: new Date().toISOString(),
      })
      .eq('id', existing.id)

    if (updateError) {
      console.error('[MCP buyer] submit_enquiry lead update error:', updateError.message)
      return { error: 'internal_error', message: 'Failed to process enquiry', status: 500 }
    }

    leadId = existing.id
  } else {
    const { data: newLead, error: leadInsertError } = await supabase
      .from('leads')
      .insert({
        full_name: data.full_name,
        business_name: data.business_name,
        email: data.email.toLowerCase(),
        phone: data.phone ?? null,
        country: data.country,
        status: 'New',
        enquiry_count: 1,
        last_activity_at: new Date().toISOString(),
      })
      .select('id')
      .single()

    if (leadInsertError || !newLead) {
      console.error('[MCP buyer] submit_enquiry lead insert error:', leadInsertError?.message)
      return { error: 'internal_error', message: 'Failed to process enquiry', status: 500 }
    }

    leadId = newLead.id
  }

  // Generate reference and insert enquiry
  const now = new Date()
  const y = now.getUTCFullYear()
  const m = String(now.getUTCMonth() + 1).padStart(2, '0')
  const d = String(now.getUTCDate()).padStart(2, '0')
  const random = Math.floor(Math.random() * 0xffff).toString(16).padStart(4, '0')
  const reference = `ENQ-${y}${m}${d}-${random}`

  const { data: enquiry, error: enquiryError } = await supabase
    .from('enquiries')
    .insert({
      reference,
      full_name: data.full_name,
      business_name: data.business_name,
      email: data.email,
      phone: data.phone ?? null,
      country: data.country,
      delivery_destination: data.delivery_destination ?? null,
      device_lines: data.device_lines,
      notes: data.notes ?? null,
      status: 'Linked',
      lead_id: leadId,
    })
    .select('id, reference')
    .single()

  if (enquiryError || !enquiry) {
    console.error('[MCP buyer] submit_enquiry insert error:', enquiryError?.message)
    return { error: 'internal_error', message: 'Failed to create enquiry', status: 500 }
  }

  // Best-effort: enqueue confirmation email
  try {
    await supabase.rpc('pgmq_send', {
      queue_name: 'enquiry-confirmation',
      msg: {
        enquiry_id: enquiry.id,
        reference: enquiry.reference,
        email: data.email,
        full_name: data.full_name,
        device_lines: data.device_lines,
      },
    })
  } catch {
    // Non-fatal
  }

  return {
    data: { reference: enquiry.reference },
    status: 201,
  }
}

// ---------------------------------------------------------------------------
// get_quotation_status
// ---------------------------------------------------------------------------

async function handleGetQuotationStatus(
  input: unknown,
  _userId: string,
  userEmail: string | undefined
): Promise<ToolResult> {
  const parsed = getQuotationStatusSchema.safeParse(input)
  if (!parsed.success) {
    return {
      error: 'validation_error',
      message: 'Input validation failed',
      fields: parsed.error.flatten().fieldErrors as Record<string, string[]>,
      status: 400,
    }
  }

  const { reference } = parsed.data
  const supabase = createServerClient()

  // Fetch the quotation — only expose fields appropriate for a buyer
  const { data: quotation, error } = await supabase
    .from('quotations')
    .select(
      `reference,
       status,
       version,
       total_ngn,
       validity_expires_at,
       accepted_at,
       sent_at,
       created_at,
       lead:leads(full_name, business_name, email)`
    )
    .eq('reference', reference)
    .single()

  if (error || !quotation) {
    return { error: 'not_found', message: 'Quotation not found', status: 404 }
  }

  // Verify the quotation belongs to this buyer by matching the lead email
  // against the authenticated user's email from the validated token
  const lead = quotation.lead as { email: string } | null
  if (userEmail && lead?.email && lead.email.toLowerCase() !== userEmail.toLowerCase()) {
    return { error: 'not_found', message: 'Quotation not found', status: 404 }
  }

  return { data: quotation, status: 200 }
}

// ---------------------------------------------------------------------------
// accept_quotation
// ---------------------------------------------------------------------------

function generateOrderReference(): string {
  const now = new Date()
  const y = now.getUTCFullYear()
  const m = String(now.getUTCMonth() + 1).padStart(2, '0')
  const d = String(now.getUTCDate()).padStart(2, '0')
  const random = Math.floor(Math.random() * 0xffff).toString(16).padStart(4, '0')
  return `ORD-${y}${m}${d}-${random}`
}

async function handleAcceptQuotation(
  input: unknown,
  _userId: string,
  _userEmail: string | undefined
): Promise<ToolResult> {
  const parsed = acceptQuotationSchema.safeParse(input)
  if (!parsed.success) {
    return {
      error: 'validation_error',
      message: 'Input validation failed',
      fields: parsed.error.flatten().fieldErrors as Record<string, string[]>,
      status: 400,
    }
  }

  const { accept_token } = parsed.data
  const supabase = createServerClient()

  // Fetch the quotation by accept_token
  const { data: quotation, error: fetchError } = await supabase
    .from('quotations')
    .select('*')
    .eq('accept_token', accept_token)
    .single()

  if (fetchError || !quotation) {
    return { error: 'not_found', message: 'Quotation not found', status: 404 }
  }

  const qStatus = quotation.status as string

  if (qStatus === 'Expired') {
    return { error: 'expired', message: 'This quotation has expired', status: 422 }
  }

  if (qStatus === 'Cancelled' || qStatus === 'Accepted') {
    return {
      error: 'invalid_status',
      message: `This quotation has already been ${qStatus.toLowerCase()}`,
      status: 422,
    }
  }

  const now = new Date().toISOString()

  // Mark quotation as Accepted
  const { error: quotationUpdateError } = await supabase
    .from('quotations')
    .update({ status: 'Accepted', accepted_at: now, updated_at: now })
    .eq('id', quotation.id)

  if (quotationUpdateError) {
    console.error('[MCP buyer] accept_quotation update error:', quotationUpdateError.message)
    return { error: 'internal_error', message: 'Failed to accept quotation', status: 500 }
  }

  // Create order
  const orderReference = generateOrderReference()

  const { data: order, error: orderInsertError } = await supabase
    .from('orders')
    .insert({
      reference: orderReference,
      quotation_id: quotation.id,
      lead_id: quotation.lead_id,
      status: 'Pending Payment',
      order_total_ngn: quotation.total_ngn,
    })
    .select('id')
    .single()

  if (orderInsertError || !order) {
    console.error('[MCP buyer] accept_quotation order insert error:', orderInsertError?.message)
    return { error: 'internal_error', message: 'Failed to create order', status: 500 }
  }

  // Copy quotation_lines into order_lines
  const { data: quotationLines, error: linesError } = await supabase
    .from('quotation_lines')
    .select('device_id, quantity, unit_price_ngn, line_total_ngn')
    .eq('quotation_id', quotation.id)

  if (linesError) {
    console.error('[MCP buyer] accept_quotation fetch lines error:', linesError.message)
    return { error: 'internal_error', message: 'Failed to fetch quotation lines', status: 500 }
  }

  if (quotationLines && quotationLines.length > 0) {
    const { error: orderLinesError } = await supabase
      .from('order_lines')
      .insert(
        quotationLines.map((line) => ({
          order_id: order.id,
          device_id: line.device_id,
          quantity: line.quantity,
          unit_price_ngn: line.unit_price_ngn,
          line_total_ngn: line.line_total_ngn,
        }))
      )

    if (orderLinesError) {
      console.error('[MCP buyer] accept_quotation order lines insert error:', orderLinesError.message)
      return { error: 'internal_error', message: 'Failed to create order lines', status: 500 }
    }
  }

  // Convert lead (best-effort)
  await supabase
    .from('leads')
    .update({ status: 'Converted', updated_at: now })
    .eq('id', quotation.lead_id)

  // Stop active follow-up sequences (best-effort)
  await supabase
    .from('follow_up_sequences')
    .update({ status: 'Stopped' })
    .eq('lead_id', quotation.lead_id)
    .eq('status', 'Pending')

  return {
    data: {
      order_reference: orderReference,
      quotation_id: quotation.id,
      lead_id: quotation.lead_id,
    },
    status: 201,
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
// Tool registry
// ---------------------------------------------------------------------------

type ToolHandler = (
  input: unknown,
  userId: string,
  userEmail: string | undefined
) => Promise<ToolResult>

const TOOLS: Record<string, ToolHandler> = {
  submit_enquiry: handleSubmitEnquiry,
  get_quotation_status: handleGetQuotationStatus,
  accept_quotation: handleAcceptQuotation,
}

// ---------------------------------------------------------------------------
// Route handler
// ---------------------------------------------------------------------------

export async function POST(request: NextRequest) {
  // -------------------------------------------------------------------------
  // 1. Validate Authorization: Bearer <token>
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

  const user = await validateBearerToken(token)

  if (!user) {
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

  const identity = user.email ?? user.id

  // -------------------------------------------------------------------------
  // 2. Parse request body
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
  // 3. Tool dispatch
  // -------------------------------------------------------------------------
  const handler = TOOLS[tool]
  if (!handler) {
    await logInvocation({
      toolName: tool,
      identity,
      inputHash,
      outcome: 'error',
      httpStatus: 404,
    })
    return NextResponse.json(
      { error: 'unknown_tool', message: `Unknown tool: "${tool}"` },
      { status: 404 }
    )
  }

  // -------------------------------------------------------------------------
  // 4. Execute tool
  // -------------------------------------------------------------------------
  const result = await handler(input, user.id, user.email)

  // -------------------------------------------------------------------------
  // 5. Log and return
  // -------------------------------------------------------------------------
  if ('error' in result) {
    const outcome =
      result.error === 'validation_error'
        ? 'validation_error'
        : result.status === 401
        ? 'unauthorized'
        : 'error'

    await logInvocation({
      toolName: tool,
      identity,
      inputHash,
      outcome,
      httpStatus: result.status,
    })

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

  await logInvocation({
    toolName: tool,
    identity,
    inputHash,
    outcome: 'success',
    httpStatus: result.status,
  })

  return NextResponse.json(result.data, { status: result.status })
}
