/**
 * POST /api/mcp/public
 *
 * Public MCP endpoint — no authentication required.
 * Exposes three tools: list_devices, get_device, get_stock_levels.
 *
 * Features:
 *  - Zod input validation per tool
 *  - Sliding-window rate limiting: 60 req/min per IP (in-memory)
 *  - Best-effort logging to mcp_tool_logs (SHA-256 input hash, outcome, http_status)
 *
 * Requirements: 12.1, 12.4, 12.5, 12.6
 */

import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createHash } from 'crypto'
import { createServerClient } from '@/lib/supabase/server'

// ---------------------------------------------------------------------------
// Rate limiter — sliding window, 60 requests per 60 seconds per IP
// ---------------------------------------------------------------------------

/** Map<ip, timestamps[]> — module-level, persists across requests in the same process */
const rateLimitMap = new Map<string, number[]>()

const RATE_LIMIT_WINDOW_MS = 60_000
const RATE_LIMIT_MAX = 60

function checkRateLimit(ip: string): { allowed: boolean; retryAfterSeconds?: number } {
  const now = Date.now()
  const windowStart = now - RATE_LIMIT_WINDOW_MS

  let timestamps = rateLimitMap.get(ip) ?? []
  // Keep only timestamps within the sliding window
  timestamps = timestamps.filter((t) => t > windowStart)

  if (timestamps.length >= RATE_LIMIT_MAX) {
    // Oldest timestamp in the current window
    const oldest = timestamps[0]
    const retryAfterSeconds = Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - now) / 1000)
    rateLimitMap.set(ip, timestamps)
    return { allowed: false, retryAfterSeconds: Math.max(1, retryAfterSeconds) }
  }

  timestamps.push(now)
  rateLimitMap.set(ip, timestamps)
  return { allowed: true }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function getClientIp(request: NextRequest): string {
  return (
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    request.headers.get('x-real-ip') ??
    '127.0.0.1'
  )
}

function hashInput(input: unknown): string {
  return createHash('sha256').update(JSON.stringify(input)).digest('hex')
}

/** Best-effort log to mcp_tool_logs — never throws. */
async function logInvocation(params: {
  toolName: string
  inputHash: string
  outcome: 'success' | 'error' | 'rate_limited' | 'validation_error'
  httpStatus: number
}): Promise<void> {
  try {
    const supabase = createServerClient()
    await supabase.from('mcp_tool_logs').insert({
      tool_name: params.toolName,
      identity: 'anonymous',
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

const listDevicesSchema = z.object({
  series: z.string().optional(),
  grade: z.string().optional(),
  limit: z.number().int().min(1).max(100).optional(),
})

const getDeviceSchema = z.object({
  model: z.string().min(1),
  storage: z.string().optional(),
})

const getStockLevelsSchema = z.object({
  device_id: z.string().uuid(),
})

// ---------------------------------------------------------------------------
// Tool handlers
// ---------------------------------------------------------------------------

type ToolResult =
  | { data: unknown; status: 200 }
  | { error: string; message: string; status: 404 | 500 }

async function handleListDevices(input: unknown): Promise<ToolResult> {
  const parsed = listDevicesSchema.safeParse(input)
  if (!parsed.success) {
    return {
      error: 'validation_error',
      message: 'Input validation failed',
      status: 400 as never,
    }
  }

  const { series, grade, limit = 20 } = parsed.data
  const supabase = createServerClient()

  let query = supabase
    .from('devices')
    .select('id, model, storage_capacity, series, grade, quantity_available, price_ngn, image_urls, status')
    .neq('status', 'Archived')

  if (series) query = query.eq('series', series)
  if (grade) query = query.eq('grade', grade)
  query = query.limit(limit)

  const { data, error } = await query

  if (error) {
    console.error('[MCP public] list_devices error:', error.message)
    return { error: 'internal_error', message: 'Failed to fetch devices', status: 500 }
  }

  return { data, status: 200 }
}

async function handleGetDevice(input: unknown): Promise<ToolResult> {
  const parsed = getDeviceSchema.safeParse(input)
  if (!parsed.success) {
    return {
      error: 'validation_error',
      message: 'Input validation failed',
      status: 400 as never,
    }
  }

  const { model, storage } = parsed.data
  const supabase = createServerClient()

  let query = supabase
    .from('devices')
    .select('*')
    .neq('status', 'Archived')
    .ilike('model', `%${model}%`)

  if (storage) query = query.eq('storage_capacity', storage)

  const { data, error } = await query.limit(1).maybeSingle()

  if (error) {
    console.error('[MCP public] get_device error:', error.message)
    return { error: 'internal_error', message: 'Failed to fetch device', status: 500 }
  }

  if (!data) {
    return { error: 'not_found', message: 'Device not found', status: 404 }
  }

  return { data, status: 200 }
}

async function handleGetStockLevels(input: unknown): Promise<ToolResult> {
  const parsed = getStockLevelsSchema.safeParse(input)
  if (!parsed.success) {
    return {
      error: 'validation_error',
      message: 'Input validation failed',
      status: 400 as never,
    }
  }

  const { device_id } = parsed.data
  const supabase = createServerClient()

  const { data, error } = await supabase
    .from('devices')
    .select('id, model, storage_capacity, grade, quantity_available, quantity_reserved, status')
    .eq('id', device_id)
    .neq('status', 'Archived')
    .maybeSingle()

  if (error) {
    console.error('[MCP public] get_stock_levels error:', error.message)
    return { error: 'internal_error', message: 'Failed to fetch stock levels', status: 500 }
  }

  if (!data) {
    return { error: 'not_found', message: 'Device not found', status: 404 }
  }

  return { data, status: 200 }
}

// ---------------------------------------------------------------------------
// Request body schema
// ---------------------------------------------------------------------------

const requestBodySchema = z.object({
  tool: z.string(),
  input: z.unknown().default({}),
})

// ---------------------------------------------------------------------------
// Tool registry
// ---------------------------------------------------------------------------

const TOOLS: Record<string, (input: unknown) => Promise<ToolResult>> = {
  list_devices: handleListDevices,
  get_device: handleGetDevice,
  get_stock_levels: handleGetStockLevels,
}

// ---------------------------------------------------------------------------
// Route handler
// ---------------------------------------------------------------------------

export async function POST(request: NextRequest) {
  const ip = getClientIp(request)

  // Parse request body first so we always have something to hash for logging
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

  // ---------------------------------------------------------------------------
  // Rate limiting — applied before any DB work
  // ---------------------------------------------------------------------------
  const rateCheck = checkRateLimit(ip)
  if (!rateCheck.allowed) {
    // Best-effort log for rate-limited requests
    await logInvocation({
      toolName: tool,
      inputHash,
      outcome: 'rate_limited',
      httpStatus: 429,
    })

    return NextResponse.json(
      { error: 'rate_limited', message: 'Too many requests. Please wait before retrying.' },
      {
        status: 429,
        headers: {
          'Retry-After': String(rateCheck.retryAfterSeconds ?? 60),
        },
      }
    )
  }

  // ---------------------------------------------------------------------------
  // Tool dispatch
  // ---------------------------------------------------------------------------
  const handler = TOOLS[tool]
  if (!handler) {
    await logInvocation({ toolName: tool, inputHash, outcome: 'error', httpStatus: 404 })
    return NextResponse.json(
      { error: 'unknown_tool', message: `Unknown tool: "${tool}"` },
      { status: 404 }
    )
  }

  // Validate input schema per tool — the handler returns the validation result
  const result = await handler(input)

  // Determine outcome and http_status for logging
  if ('error' in result) {
    const outcome =
      result.error === 'validation_error'
        ? 'validation_error'
        : result.status === 404
        ? 'error'
        : 'error'
    await logInvocation({ toolName: tool, inputHash, outcome, httpStatus: result.status })

    if (result.error === 'validation_error') {
      return NextResponse.json(
        {
          error: 'validation_error',
          message: result.message,
          fields: [],
        },
        { status: 400 }
      )
    }

    return NextResponse.json(
      { error: result.error, message: result.message },
      { status: result.status }
    )
  }

  await logInvocation({ toolName: tool, inputHash, outcome: 'success', httpStatus: 200 })
  return NextResponse.json(result.data, { status: 200 })
}
