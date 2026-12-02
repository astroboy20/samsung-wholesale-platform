import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createServerClient } from '@/lib/supabase/server'

/**
 * GET /api/inventory
 *
 * Returns a JSON array of device SKUs from Supabase, filtered by optional
 * query parameters. Excludes Archived devices by default unless `status` is
 * explicitly supplied.
 *
 * Query parameters (all optional):
 *   series  — filter by series  (e.g. "S Series")
 *   model   — partial model name match (case-insensitive)
 *   grade   — filter by grade   (A | B | C | Refurbished)
 *   status  — filter by status  (Active | Low Stock | Out of Stock | Archived)
 *
 * Requirements: 2.2, 2.3
 */

const querySchema = z.object({
  series: z.string().optional(),
  model:  z.string().optional(),
  grade:  z.enum(['A', 'B', 'C', 'Refurbished']).optional(),
  status: z.enum(['Active', 'Low Stock', 'Out of Stock', 'Archived']).optional(),
})

export async function GET(request: NextRequest) {
  // Parse and validate query parameters
  const { searchParams } = request.nextUrl
  const rawParams = {
    series: searchParams.get('series') ?? undefined,
    model:  searchParams.get('model')  ?? undefined,
    grade:  searchParams.get('grade')  ?? undefined,
    status: searchParams.get('status') ?? undefined,
  }

  const parsed = querySchema.safeParse(rawParams)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid query parameters', details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    )
  }

  const { series, model, grade, status } = parsed.data

  const supabase = await createServerClient()

  let query = supabase.from('devices').select('*')

  // If no explicit status filter, exclude Archived devices (public catalogue default)
  if (status) {
    query = query.eq('status', status)
  } else {
    query = query.neq('status', 'Archived')
  }

  if (series) query = query.eq('series', series)
  if (grade)  query = query.eq('grade', grade)
  // ilike provides case-insensitive partial match for model name (Req 2.3)
  if (model)  query = query.ilike('model', `%${model}%`)

  // The (series, status) index on devices ensures this query executes well within 400 ms (Req 2.2)
  query = query.order('series').order('model')

  const { data, error } = await query

  if (error) {
    console.error('[GET /api/inventory] Supabase error:', error.message)
    return NextResponse.json(
      { error: 'Failed to fetch inventory' },
      { status: 500 }
    )
  }

  return NextResponse.json(data, {
    headers: {
      // Allow client-side caching for up to 30 s but always revalidate
      'Cache-Control': 'public, max-age=30, stale-while-revalidate=60',
    },
  })
}
