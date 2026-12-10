/**
 * GET /api/mcp/logs
 *
 * Returns recent mcp_tool_logs rows and aggregated rate-limit stats.
 *
 * Query parameters:
 *   tool_name  — filter by exact tool name
 *   from       — ISO date string (start of range, inclusive)
 *   to         — ISO date string (end of range, inclusive)
 *   limit      — max rows to return (default 100, max 500)
 *   offset     — pagination offset (default 0)
 *
 * Response:
 *   {
 *     logs: McpToolLog[],
 *     total: number,
 *     rate_limit_hits: RateLimitHit[],   // per-tool count of rate_limited outcomes
 *     tool_names: string[],              // distinct tool names for filter dropdown
 *   }
 *
 * Requirements: 12.5
 */

import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createServerClient } from '@/lib/supabase/server'

// ---------------------------------------------------------------------------
// Query param schema
// ---------------------------------------------------------------------------

const querySchema = z.object({
  tool_name: z.string().optional(),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  limit: z.coerce.number().int().min(1).max(500).optional().default(100),
  offset: z.coerce.number().int().min(0).optional().default(0),
})

// ---------------------------------------------------------------------------
// GET handler
// ---------------------------------------------------------------------------

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl

  const parsed = querySchema.safeParse({
    tool_name: searchParams.get('tool_name') ?? undefined,
    from: searchParams.get('from') ?? undefined,
    to: searchParams.get('to') ?? undefined,
    limit: searchParams.get('limit') ?? undefined,
    offset: searchParams.get('offset') ?? undefined,
  })

  if (!parsed.success) {
    return NextResponse.json(
      { error: 'validation_error', fields: parsed.error.flatten().fieldErrors },
      { status: 400 }
    )
  }

  const { tool_name, from, to, limit, offset } = parsed.data
  const supabase = createServerClient()

  // ---------------------------------------------------------------------------
  // Build the main log query
  // ---------------------------------------------------------------------------

  let logsQuery = supabase
    .from('mcp_tool_logs')
    .select('id, tool_name, identity, outcome, http_status, invoked_at', { count: 'exact' })
    .order('invoked_at', { ascending: false })
    .range(offset, offset + limit - 1)

  if (tool_name) logsQuery = logsQuery.eq('tool_name', tool_name)
  if (from) logsQuery = logsQuery.gte('invoked_at', from)
  if (to) logsQuery = logsQuery.lte('invoked_at', to)

  // ---------------------------------------------------------------------------
  // Build rate-limit hits aggregate query (always covers the same filters)
  // ---------------------------------------------------------------------------

  let rateLimitQuery = supabase
    .from('mcp_tool_logs')
    .select('tool_name')
    .eq('outcome', 'rate_limited')

  if (tool_name) rateLimitQuery = rateLimitQuery.eq('tool_name', tool_name)
  if (from) rateLimitQuery = rateLimitQuery.gte('invoked_at', from)
  if (to) rateLimitQuery = rateLimitQuery.lte('invoked_at', to)

  // ---------------------------------------------------------------------------
  // Build distinct tool names query (for the filter dropdown)
  // ---------------------------------------------------------------------------

  const toolNamesQuery = supabase
    .from('mcp_tool_logs')
    .select('tool_name')
    .order('tool_name', { ascending: true })

  // Run all three queries in parallel
  const [logsResult, rateLimitResult, toolNamesResult] = await Promise.all([
    logsQuery,
    rateLimitQuery,
    toolNamesQuery,
  ])

  if (logsResult.error) {
    console.error('[MCP logs] fetch error:', logsResult.error.message)
    return NextResponse.json({ error: 'Failed to fetch MCP logs' }, { status: 500 })
  }

  // Aggregate rate-limit hits per tool
  const rateLimitHitsMap = new Map<string, number>()
  if (!rateLimitResult.error) {
    for (const row of rateLimitResult.data ?? []) {
      const count = rateLimitHitsMap.get(row.tool_name) ?? 0
      rateLimitHitsMap.set(row.tool_name, count + 1)
    }
  }

  const rateLimitHits = Array.from(rateLimitHitsMap.entries())
    .map(([tool_name, count]) => ({ tool_name, count }))
    .sort((a, b) => b.count - a.count)

  // Distinct tool names
  const toolNames = Array.from(
    new Set((toolNamesResult.data ?? []).map((r) => r.tool_name as string))
  ).sort()

  return NextResponse.json({
    logs: logsResult.data ?? [],
    total: logsResult.count ?? 0,
    rate_limit_hits: rateLimitHits,
    tool_names: toolNames,
  })
}
