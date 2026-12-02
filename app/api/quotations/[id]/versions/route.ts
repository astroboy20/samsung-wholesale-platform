import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { requirePermission } from '@/lib/admin-auth'

/**
 * GET /api/quotations/[id]/versions
 *
 * Returns all historical version snapshots for a quotation, ordered by
 * version number descending. Each row contains the full pricing_snapshot
 * JSONB so the editor can render an immutable diff per version.
 *
 * Requirements: 7.3
 */

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

interface RouteContext {
  params: Promise<{ id: string }>
}

export async function GET(request: NextRequest, context: RouteContext) {
  const denied = await requirePermission('quotations:read')(request)
  if (denied) return denied

  const { id } = await context.params

  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: 'Invalid quotation ID' }, { status: 400 })
  }

  const supabase = createServerClient()

  // Verify the quotation exists first
  const { data: quotation, error: quotationError } = await supabase
    .from('quotations')
    .select('id')
    .eq('id', id)
    .single()

  if (quotationError || !quotation) {
    return NextResponse.json({ error: 'Quotation not found' }, { status: 404 })
  }

  // Fetch all version snapshots for this quotation
  const { data: versions, error } = await supabase
    .from('quotation_versions')
    .select('*')
    .eq('quotation_id', id)
    .order('version', { ascending: false })

  if (error) {
    console.error('[GET /api/quotations/[id]/versions] Supabase error:', error.message)
    return NextResponse.json(
      { error: 'Failed to fetch version history' },
      { status: 500 }
    )
  }

  return NextResponse.json(versions ?? [])
}
