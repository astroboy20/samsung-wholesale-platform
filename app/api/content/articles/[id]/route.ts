import 'server-only'

import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { sanityClient } from '@/lib/sanity/client'
import { createServerClient, createAnonServerClient } from '@/lib/supabase/server'
import { requirePermission } from '@/lib/admin-auth'

/**
 * PATCH /api/content/articles/[id]
 *
 * Updates the editorialStatus of a Sanity blogPost document.
 * Requires Admin auth (content:write permission).
 * Writes a Supabase audit_logs entry with before/after values.
 *
 * Request body: { editorialStatus: string }
 *
 * Requirements: 9.6, 9.10, 14.5
 */

// ---------------------------------------------------------------------------
// Zod schema
// ---------------------------------------------------------------------------

const EDITORIAL_STATUSES = ['draft', 'inReview', 'approved', 'published', 'rejected'] as const
type EditorialStatus = (typeof EDITORIAL_STATUSES)[number]

const patchBodySchema = z.object({
  editorialStatus: z.enum(EDITORIAL_STATUSES, {
    errorMap: () => ({
      message: `editorialStatus must be one of: ${EDITORIAL_STATUSES.join(', ')}`,
    }),
  }),
})

// ---------------------------------------------------------------------------
// PATCH /api/content/articles/[id]
// ---------------------------------------------------------------------------

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  // Auth check — requires content:write permission
  const denied = await requirePermission('content:write')(request)
  if (denied) return denied

  const { id: documentId } = await params

  if (!documentId || typeof documentId !== 'string') {
    return NextResponse.json({ error: 'Missing document id' }, { status: 400 })
  }

  // Parse and validate request body
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const parsed = patchBodySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', fields: parsed.error.flatten().fieldErrors },
      { status: 422 }
    )
  }

  const { editorialStatus } = parsed.data

  // Fetch existing document from Sanity to capture before_value
  let beforeStatus: EditorialStatus | null = null
  let documentTitle: string | null = null
  try {
    const existing = await sanityClient.fetch<{
      _id: string
      title: string
      editorialStatus: EditorialStatus
    } | null>(
      `*[_type == "blogPost" && _id == $id][0] { _id, title, editorialStatus }`,
      { id: documentId }
    )

    if (!existing) {
      return NextResponse.json(
        { error: `Article with id '${documentId}' not found` },
        { status: 404 }
      )
    }

    beforeStatus = existing.editorialStatus
    documentTitle = existing.title
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[PATCH /api/content/articles/[id]] Sanity fetch error:', message)
    return NextResponse.json({ error: 'Failed to fetch article from Sanity' }, { status: 500 })
  }

  // Apply the patch via the Sanity write client
  try {
    await sanityClient
      .patch(documentId)
      .set({ editorialStatus })
      .commit()
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[PATCH /api/content/articles/[id]] Sanity patch error:', message)
    return NextResponse.json({ error: 'Failed to update article in Sanity' }, { status: 500 })
  }

  // Write audit log to Supabase (best-effort — must not block the response)
  try {
    const supabase = createServerClient()
    const anonClient = await createAnonServerClient()

    let adminId: string | null = null
    const {
      data: { user },
    } = await anonClient.auth.getUser()

    if (user) {
      const { data: adminUser } = await supabase
        .from('admin_users')
        .select('id')
        .eq('auth_id', user.id)
        .single()
      if (adminUser) adminId = adminUser.id
    }

    const ip =
      request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
      request.headers.get('x-real-ip') ??
      null

    await supabase.from('audit_logs').insert({
      admin_id: adminId,
      action_type: 'update',
      resource_type: 'sanity_blog_post',
      resource_id: null, // Sanity IDs are strings, not UUIDs
      before_value: {
        sanityDocumentId: documentId,
        title: documentTitle,
        editorialStatus: beforeStatus,
      },
      after_value: {
        sanityDocumentId: documentId,
        title: documentTitle,
        editorialStatus,
      },
      ip_address: ip,
    })
  } catch (auditErr) {
    // Audit log failure must never block the response
    console.warn(
      '[PATCH /api/content/articles/[id]] Failed to write audit log:',
      auditErr instanceof Error ? auditErr.message : auditErr
    )
  }

  return NextResponse.json({
    ok: true,
    id: documentId,
    editorialStatus,
  })
}
