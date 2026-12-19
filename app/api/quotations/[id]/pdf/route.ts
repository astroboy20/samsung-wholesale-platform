import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { requirePermission } from '@/lib/admin-auth'

/**
 * POST /api/quotations/[id]/pdf
 *
 * Generates a shareable public URL for the quotation at /q/[accept_token].
 * No external service required — the HTML is rendered server-side by the
 * Next.js route at /q/[token].
 *
 * Requirements: 7.5
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

interface RouteContext {
  params: Promise<{ id: string }>
}

export async function POST(request: NextRequest, context: RouteContext) {
  const denied = await requirePermission('quotations:write')(request)
  if (denied) return denied

  const { id } = await context.params

  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: 'Invalid quotation ID' }, { status: 400 })
  }

  const supabase = createServerClient()

  // Fetch the quotation — just need the accept_token
  const { data: quotation, error: fetchError } = await supabase
    .from('quotations')
    .select('id, accept_token')
    .eq('id', id)
    .single()

  if (fetchError || !quotation) {
    return NextResponse.json({ error: 'Quotation not found' }, { status: 404 })
  }

  if (!quotation.accept_token) {
    return NextResponse.json({ error: 'Quotation has no accept_token — cannot generate shareable URL' }, { status: 422 })
  }

  // Build the shareable URL — /q/[accept_token]
  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, '')
    ?? process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '')
    ?? request.nextUrl.origin

  const pdf_url = `${baseUrl}/q/${quotation.accept_token}`

  // Persist the URL on the quotation row
  const { error: updateError } = await supabase
    .from('quotations')
    .update({ pdf_url, updated_at: new Date().toISOString() })
    .eq('id', id)

  if (updateError) {
    console.error('[POST /api/quotations/[id]/pdf] Update error:', updateError.message)
    return NextResponse.json({ error: 'Failed to save quotation link' }, { status: 500 })
  }

  return NextResponse.json({ pdf_url })
}
