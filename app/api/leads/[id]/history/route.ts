import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { requirePermission } from '@/lib/admin-auth'

/**
 * GET /api/leads/[id]/history
 *
 * Returns the full status history for a lead, ordered by changed_at descending.
 *
 * Requirements: 6.4, 6.7
 */

interface RouteContext {
  params: Promise<{ id: string }>
}

export async function GET(request: NextRequest, context: RouteContext) {
  // Auth guard
  const denied = await requirePermission('leads:read')(request)
  if (denied) return denied

  const { id: leadId } = await context.params

  const uuidRegex =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  if (!uuidRegex.test(leadId)) {
    return NextResponse.json({ error: 'Invalid lead ID' }, { status: 400 })
  }

  const supabase = createServerClient()

  const { data: history, error } = await supabase
    .from('lead_status_history')
    .select('*')
    .eq('lead_id', leadId)
    .order('changed_at', { ascending: false })

  if (error) {
    console.error('[GET /api/leads/[id]/history] Supabase error:', error.message)
    return NextResponse.json({ error: 'Failed to fetch lead history' }, { status: 500 })
  }

  return NextResponse.json(history ?? [])
}
