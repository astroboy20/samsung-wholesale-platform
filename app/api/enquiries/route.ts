import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createServerClient } from '@/lib/supabase/server'
import { requirePermission } from '@/lib/admin-auth'

/**
 * GET /api/enquiries
 *
 * Admin view: returns all enquiries with lead linkage. Supports filtering by
 * status, search by reference or buyer name, and optional lead_id scoping.
 *
 * Query parameters (all optional):
 *   status   — filter by enquiry status (New | Linked | Archived)
 *   search   — partial match on reference, full_name, business_name, or email
 *   lead_id  — return only enquiries linked to a specific lead UUID
 *   page     — page number (1-based, default 1)
 *   limit    — page size (default 20, max 100)
 *
 * Requirements: 6.7
 */

const ENQUIRY_STATUSES = ['New', 'Linked', 'Archived'] as const

const getQuerySchema = z.object({
  status: z.enum(ENQUIRY_STATUSES).optional(),
  search: z.string().optional(),
  lead_id: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
})

export async function GET(request: NextRequest) {
  // Auth guard — requires enquiries:read permission
  const denied = await requirePermission('enquiries:read')(request)
  if (denied) return denied

  const { searchParams } = request.nextUrl
  const rawParams = {
    status: searchParams.get('status') ?? undefined,
    search: searchParams.get('search') ?? undefined,
    lead_id: searchParams.get('lead_id') ?? undefined,
    page: searchParams.get('page') ?? undefined,
    limit: searchParams.get('limit') ?? undefined,
  }

  const parsed = getQuerySchema.safeParse(rawParams)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid query parameters', details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    )
  }

  const { status, search, lead_id, page, limit } = parsed.data
  const offset = (page - 1) * limit

  const supabase = createServerClient()

  // Join with leads to surface lead linkage details
  let query = supabase
    .from('enquiries')
    .select('*, lead:leads(id, full_name, business_name, status)', { count: 'exact' })

  if (status) {
    query = query.eq('status', status)
  }

  if (lead_id) {
    query = query.eq('lead_id', lead_id)
  }

  if (search) {
    query = query.or(
      `reference.ilike.%${search}%,full_name.ilike.%${search}%,business_name.ilike.%${search}%,email.ilike.%${search}%`
    )
  }

  query = query
    .order('submitted_at', { ascending: false })
    .range(offset, offset + limit - 1)

  const { data: enquiries, error, count } = await query

  if (error) {
    console.error('[GET /api/enquiries] Supabase error:', error.message)
    return NextResponse.json(
      { error: 'Failed to fetch enquiries' },
      { status: 500 }
    )
  }

  return NextResponse.json({
    enquiries: enquiries ?? [],
    total: count ?? 0,
    page,
    limit,
  })
}

// ---------------------------------------------------------------------------

/**
 * POST /api/enquiries
 *
 * Creates a new enquiry record. Deduplicates leads by email (case-insensitive).
 * Enqueues a confirmation email job via pgmq.
 *
 * Requirements: 3.3, 3.5, 6.1, 6.2
 */

// ---------------------------------------------------------------------------
// Zod schema
// ---------------------------------------------------------------------------

const deviceLineSchema = z.object({
  model:            z.string().min(1),
  storage:          z.string().min(1),
  quantity:         z.number().int().min(1),
  grade_preference: z.string().optional().default('Any grade'),
})

const enquiryBodySchema = z.object({
  full_name:            z.string().min(1, 'Full name is required'),
  business_name:        z.string().min(1, 'Business name is required'),
  email:                z.string().email('A valid work email is required'),
  phone:                z.string().optional(),
  country:              z.string().min(1, 'Country is required'),
  delivery_destination: z.string().optional(),
  device_lines:         z.array(deviceLineSchema).min(1, 'At least one device line is required'),
  notes:                z.string().optional(),
  source_url:           z.string().optional(),
})

export type EnquiryBody = z.infer<typeof enquiryBodySchema>

// ---------------------------------------------------------------------------
// Reference generator — ENQ-{YYYYMMDD}-{random4hex}
// ---------------------------------------------------------------------------

function generateReference(): string {
  const now    = new Date()
  const y      = now.getUTCFullYear()
  const m      = String(now.getUTCMonth() + 1).padStart(2, '0')
  const d      = String(now.getUTCDate()).padStart(2, '0')
  const random = Math.floor(Math.random() * 0xffff)
    .toString(16)
    .padStart(4, '0')
  return `ENQ-${y}${m}${d}-${random}`
}

// ---------------------------------------------------------------------------
// POST handler
// ---------------------------------------------------------------------------

export async function POST(request: NextRequest) {
  // Parse body
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  // Validate
  const parsed = enquiryBodySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:  'Validation failed',
        fields: parsed.error.flatten().fieldErrors,
      },
      { status: 422 }
    )
  }

  const data     = parsed.data
  const supabase = await createServerClient()

  // ------------------------------------------------------------------
  // 1. Upsert the lead (deduplicate by lower(email))
  // ------------------------------------------------------------------
  const { data: existingLeads, error: leadLookupError } = await supabase
    .from('leads')
    .select('id, enquiry_count')
    .ilike('email', data.email)
    .limit(1)

  if (leadLookupError) {
    console.error('[POST /api/enquiries] Lead lookup error:', leadLookupError.message)
    return NextResponse.json({ error: 'Failed to process enquiry' }, { status: 500 })
  }

  let leadId: string

  if (existingLeads && existingLeads.length > 0) {
    // Existing lead — update last activity and increment enquiry count
    const existing = existingLeads[0]
    const { error: updateError } = await supabase
      .from('leads')
      .update({
        last_activity_at: new Date().toISOString(),
        enquiry_count:    (existing.enquiry_count ?? 0) + 1,
        // Refresh contact details with the latest submission
        full_name:     data.full_name,
        business_name: data.business_name,
        phone:         data.phone ?? null,
        country:       data.country,
        updated_at:    new Date().toISOString(),
      })
      .eq('id', existing.id)

    if (updateError) {
      console.error('[POST /api/enquiries] Lead update error:', updateError.message)
      return NextResponse.json({ error: 'Failed to process enquiry' }, { status: 500 })
    }

    leadId = existing.id
  } else {
    // New lead
    const { data: newLead, error: leadInsertError } = await supabase
      .from('leads')
      .insert({
        full_name:        data.full_name,
        business_name:    data.business_name,
        email:            data.email.toLowerCase(),
        phone:            data.phone ?? null,
        country:          data.country,
        status:           'New',
        enquiry_count:    1,
        last_activity_at: new Date().toISOString(),
      })
      .select('id')
      .single()

    if (leadInsertError || !newLead) {
      console.error('[POST /api/enquiries] Lead insert error:', leadInsertError?.message)
      return NextResponse.json({ error: 'Failed to process enquiry' }, { status: 500 })
    }

    leadId = newLead.id
  }

  // ------------------------------------------------------------------
  // 2. Insert the enquiry
  // ------------------------------------------------------------------
  const reference = generateReference()
  const sourceUrl = request.headers.get('referer') ?? data.source_url ?? null

  const { data: enquiry, error: enquiryError } = await supabase
    .from('enquiries')
    .insert({
      reference,
      full_name:            data.full_name,
      business_name:        data.business_name,
      email:                data.email,
      phone:                data.phone ?? null,
      country:              data.country,
      delivery_destination: data.delivery_destination ?? null,
      device_lines:         data.device_lines,
      notes:                data.notes ?? null,
      source_url:           sourceUrl,
      status:               'Linked',
      lead_id:              leadId,
    })
    .select('id, reference')
    .single()

  if (enquiryError || !enquiry) {
    console.error('[POST /api/enquiries] Enquiry insert error:', enquiryError?.message)
    return NextResponse.json({ error: 'Failed to create enquiry' }, { status: 500 })
  }

  // ------------------------------------------------------------------
  // 3. Enqueue confirmation email via pgmq
  //    Uses Supabase's pg_net / pgmq extension.
  //    The enquiry-confirmation Edge Function dequeues from this queue.
  // ------------------------------------------------------------------
  const { error: queueError } = await supabase.rpc('pgmq_send', {
    queue_name: 'enquiry-confirmation',
    msg: {
      enquiry_id:   enquiry.id,
      reference:    enquiry.reference,
      email:        data.email,
      full_name:    data.full_name,
      device_lines: data.device_lines,
    },
  })

  if (queueError) {
    // Non-fatal: log and continue — the enquiry is already saved.
    // The admin can resend manually if needed.
    console.warn(
      '[POST /api/enquiries] pgmq enqueue warning (non-fatal):',
      queueError.message
    )
  }

  // ------------------------------------------------------------------
  // 4. Enqueue lead score recalculation via pgmq
  //    Triggered on every lead INSERT or UPDATE so the score always
  //    reflects the latest enquiry_count, country, and business_name.
  //    The lead-score Edge Function dequeues from this queue.
  // ------------------------------------------------------------------
  const { error: scoreQueueError } = await supabase.rpc('pgmq_send', {
    queue_name: 'lead-score',
    msg: { lead_id: leadId },
  })

  if (scoreQueueError) {
    // Non-fatal: the enquiry is saved and the score can be recalculated
    // on the next enquiry submission or via a manual admin trigger.
    console.warn(
      '[POST /api/enquiries] lead-score pgmq enqueue warning (non-fatal):',
      scoreQueueError.message
    )
  }

  // ------------------------------------------------------------------
  // 5. Return the reference
  // ------------------------------------------------------------------
  return NextResponse.json(
    { reference: enquiry.reference },
    { status: 201 }
  )
}
