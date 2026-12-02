import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createServerClient } from '@/lib/supabase/server'
import { requirePermission } from '@/lib/admin-auth'

/**
 * GET /api/audit-logs
 *
 * Returns a paginated, searchable list of audit log entries.
 * Only admins with audit_logs:read permission may access this endpoint.
 *
 * Query parameters (all optional):
 *   search        — partial match on resource_type or action_type
 *   action_type   — filter by create | update | delete | auth
 *   resource_type — filter by resource type string
 *   page          — page number (1-based, default 1)
 *   limit         — page size (default 20, max 100)
 *
 * Requirements: 14.5, 15.2
 */

const ACTION_TYPES = ['create', 'update', 'delete', 'auth'] as const

const querySchema = z.object({
  search: z.string().optional(),
  action_type: z.enum(ACTION_TYPES).optional(),
  resource_type: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
})

export async function GET(request: NextRequest) {
  const denied = await requirePermission('audit_logs:read')(request)
  if (denied) return denied

  const { searchParams } = request.nextUrl
  const rawParams = {
    search: searchParams.get('search') ?? undefined,
    action_type: searchParams.get('action_type') ?? undefined,
    resource_type: searchParams.get('resource_type') ?? undefined,
    page: searchParams.get('page') ?? undefined,
    limit: searchParams.get('limit') ?? undefined,
  }

  const parsed = querySchema.safeParse(rawParams)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid query parameters', fields: parsed.error.flatten().fieldErrors },
      { status: 422 }
    )
  }

  const { search, action_type, resource_type, page, limit } = parsed.data
  const offset = (page - 1) * limit
  const supabase = createServerClient()

  let query = supabase
    .from('audit_logs')
    .select('*', { count: 'exact' })

  if (action_type) {
    query = query.eq('action_type', action_type)
  }

  if (resource_type) {
    query = query.eq('resource_type', resource_type)
  }

  if (search) {
    query = query.or(
      `resource_type.ilike.%${search}%,action_type.ilike.%${search}%`
    )
  }

  query = query
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1)

  const { data: logs, error, count } = await query

  if (error) {
    console.error('[GET /api/audit-logs] Supabase error:', error.message)
    return NextResponse.json({ error: 'Failed to fetch audit logs' }, { status: 500 })
  }

  return NextResponse.json({
    logs: logs ?? [],
    total: count ?? 0,
    page,
    limit,
  })
}
