import 'server-only'

import { NextRequest, NextResponse } from 'next/server'
import { sanityClient } from '@/lib/sanity/client'
import { requirePermission } from '@/lib/admin-auth'

/**
 * GET /api/content/ideas
 *
 * Returns all contentIdea documents from Sanity, ordered by priorityScore desc.
 * Supports optional `?status=` filter to narrow by idea status.
 *
 * Requirements: 9.1, 9.10
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ContentIdea {
  _id: string
  title: string
  summary: string | null
  searchIntent: string | null
  targetAudience: string | null
  primaryKeyword: string | null
  secondaryKeywords: string[] | null
  aeoQuestions: string[] | null
  priorityScore: number | null
  priorityScoreExplanation: string | null
  sourceDocumentIds: string[] | null
  researchUrls: string[] | null
  duplicateCheckKey: string | null
  status: 'new' | 'selected' | 'briefReady' | 'draftCreated' | 'rejected'
}

// ---------------------------------------------------------------------------
// Valid status values
// ---------------------------------------------------------------------------

const VALID_STATUSES = new Set(['new', 'selected', 'briefReady', 'draftCreated', 'rejected'])

// ---------------------------------------------------------------------------
// GET /api/content/ideas
// ---------------------------------------------------------------------------

export async function GET(request: NextRequest): Promise<NextResponse> {
  // Auth check — requires content:read permission
  const denied = await requirePermission('content:read')(request)
  if (denied) return denied

  // Parse optional ?status= filter
  const { searchParams } = new URL(request.url)
  const statusParam = searchParams.get('status')

  if (statusParam && !VALID_STATUSES.has(statusParam)) {
    return NextResponse.json(
      {
        error: 'Invalid status value',
        allowed: Array.from(VALID_STATUSES),
      },
      { status: 400 }
    )
  }

  // Build GROQ query — filter by status if provided
  const filter = statusParam
    ? `_type == "contentIdea" && status == $status`
    : `_type == "contentIdea"`

  const query = `
    *[${filter}] | order(priorityScore desc) {
      _id,
      title,
      summary,
      searchIntent,
      targetAudience,
      primaryKeyword,
      secondaryKeywords,
      aeoQuestions,
      priorityScore,
      priorityScoreExplanation,
      sourceDocumentIds,
      researchUrls,
      duplicateCheckKey,
      status
    }
  `

  try {
    const ideas = await sanityClient.fetch<ContentIdea[]>(
      query,
      statusParam ? { status: statusParam } : {}
    )

    return NextResponse.json({ ideas: ideas ?? [] })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[GET /api/content/ideas] Sanity fetch error:', message)
    return NextResponse.json({ error: 'Failed to fetch content ideas' }, { status: 500 })
  }
}
