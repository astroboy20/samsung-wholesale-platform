import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { requirePermission } from '@/lib/admin-auth'

/**
 * POST /api/quotations/[id]/pdf
 *
 * Generates a PDF for the given quotation by invoking the `pdf-generator`
 * Supabase Edge Function, then stores the returned URL on the quotation row.
 *
 * Requirements: 7.5
 */

// UUID validation regex
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

interface RouteContext {
  params: Promise<{ id: string }>
}

export async function POST(request: NextRequest, context: RouteContext) {
  // Auth guard — requires quotations:write permission
  const denied = await requirePermission('quotations:write')(request)
  if (denied) return denied

  const { id } = await context.params

  // Validate UUID format
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: 'Invalid quotation ID' }, { status: 400 })
  }

  const supabase = createServerClient()

  // Fetch the quotation — 404 if not found
  const { data: quotation, error: fetchError } = await supabase
    .from('quotations')
    .select('id')
    .eq('id', id)
    .single()

  if (fetchError || !quotation) {
    return NextResponse.json({ error: 'Quotation not found' }, { status: 404 })
  }

  // Invoke the pdf-generator Edge Function
  const { data, error: fnError } = await supabase.functions.invoke('pdf-generator', {
    body: { quotation_id: id },
  })

  if (fnError) {
    return NextResponse.json(
      { error: fnError.message ?? 'Edge function invocation failed' },
      { status: 502 }
    )
  }

  const pdf_url: string | undefined = data?.pdf_url

  if (!pdf_url) {
    return NextResponse.json(
      { error: 'pdf_url missing from edge function response' },
      { status: 502 }
    )
  }

  // Persist the generated URL on the quotation row
  const { error: updateError } = await supabase
    .from('quotations')
    .update({ pdf_url, updated_at: new Date().toISOString() })
    .eq('id', id)

  if (updateError) {
    console.error('[POST /api/quotations/[id]/pdf] Update error:', updateError.message)
    return NextResponse.json({ error: 'Failed to update quotation with pdf_url' }, { status: 500 })
  }

  return NextResponse.json({ pdf_url })
}
