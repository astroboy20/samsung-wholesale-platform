import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createServerClient } from '@/lib/supabase/server'
import { requirePermission } from '@/lib/admin-auth'

/**
 * GET /api/leads
 *
 * Returns a paginated list of leads with enquiry counts, optionally filtered.
 *
 * Query parameters (all optional):
 *   status         — filter by lead status
 *   search         — partial match on full_name, business_name, or email
 *   assigned_admin — filter by assigned admin user UUID
 *   page           — page number (1-based, default 1)
 *   limit          — page size (default 20, max 100)
 *
 * Requirements: 6.7
 */

const LEAD_STATUSES = [
  'New',
  'In Review',
  'Qualified',
  'Nurturing',
  'Converted',
  'Lost',
] as const

const querySchema = z.object({
  status: z.enum(LEAD_STATUSES).optional(),
  search: z.string().optional(),
  assigned_admin: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
})

export async function GET(request: NextRequest) {
  // Auth guard — requires leads:read permission
  const denied = await requirePermission('leads:read')(request)
  if (denied) return denied

  const { searchParams } = request.nextUrl
  const rawParams = {
    status: searchParams.get('status') ?? undefined,
    search: searchParams.get('search') ?? undefined,
    assigned_admin: searchParams.get('assigned_admin') ?? undefined,
    page: searchParams.get('page') ?? undefined,
    limit: searchParams.get('limit') ?? undefined,
  }

  const parsed = querySchema.safeParse(rawParams)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid query parameters', details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    )
  }

  const { status, search, assigned_admin, page, limit } = parsed.data
  const offset = (page - 1) * limit

  const supabase = createServerClient()

  let query = supabase
    .from('leads')
    .select('*', { count: 'exact' })

  if (status) {
    query = query.eq('status', status)
  }

  if (search) {
    query = query.or(
      `full_name.ilike.%${search}%,business_name.ilike.%${search}%,email.ilike.%${search}%`
    )
  }

  if (assigned_admin) {
    query = query.eq('assigned_admin', assigned_admin)
  }

  query = query
    .order('last_activity_at', { ascending: false, nullsFirst: false })
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1)

  const { data: leads, error, count } = await query

  if (error) {
    console.error('[GET /api/leads] Supabase error:', error.message)
    return NextResponse.json(
      { error: 'Failed to fetch leads' },
      { status: 500 }
    )
  }

  return NextResponse.json({
    leads: leads ?? [],
    total: count ?? 0,
    page,
    limit,
  })
}
