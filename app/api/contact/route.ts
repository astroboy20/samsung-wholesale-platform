import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createServerClient } from '@/lib/supabase/server'

/**
 * POST /api/contact
 *
 * Validates contact form fields, inserts a row into `contact_submissions`,
 * and enqueues a confirmation email via pgmq.
 *
 * Requirements: 5.2, 5.3
 */

// ---------------------------------------------------------------------------
// Zod schema
// ---------------------------------------------------------------------------

const contactBodySchema = z.object({
  full_name:    z.string().min(1, 'Full name is required'),
  email:        z.string().email('A valid email address is required'),
  phone:        z.string().optional(),
  enquiry_type: z.string().min(1, 'Please select an enquiry type'),
  message:      z.string().min(10, 'Message must be at least 10 characters'),
})

export type ContactBody = z.infer<typeof contactBodySchema>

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
  const parsed = contactBodySchema.safeParse(body)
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
  // 1. Insert contact submission
  // ------------------------------------------------------------------
  const { data: submission, error: insertError } = await supabase
    .from('contact_submissions')
    .insert({
      full_name:    data.full_name,
      email:        data.email,
      phone:        data.phone ?? null,
      enquiry_type: data.enquiry_type,
      message:      data.message,
    })
    .select('id')
    .single()

  if (insertError || !submission) {
    console.error('[POST /api/contact] Insert error:', insertError?.message)
    return NextResponse.json({ error: 'Failed to submit enquiry' }, { status: 500 })
  }

  // ------------------------------------------------------------------
  // 2. Enqueue confirmation email via pgmq
  //    Dequeued by the enquiry-confirmation Edge Function (separate queue).
  // ------------------------------------------------------------------
  const { error: queueError } = await supabase.rpc('pgmq_send', {
    queue_name: 'contact-confirmation',
    msg: {
      submission_id: submission.id,
      email:         data.email,
      full_name:     data.full_name,
      enquiry_type:  data.enquiry_type,
    },
  })

  if (queueError) {
    // Non-fatal: the submission is saved; log and continue.
    console.warn(
      '[POST /api/contact] pgmq enqueue warning (non-fatal):',
      queueError.message
    )
  }

  return NextResponse.json({ success: true }, { status: 201 })
}
