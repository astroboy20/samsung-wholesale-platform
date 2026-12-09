import 'server-only'

import { NextRequest, NextResponse } from 'next/server'
import { sanityClient } from '@/lib/sanity/client'
import { requirePermission } from '@/lib/admin-auth'

/**
 * GET /api/content/articles
 *
 * Returns all blogPost documents from Sanity (including drafts), ordered by
 * _createdAt desc. Supports optional `?status=` filter and pagination via
 * `?page=` and `?limit=` query params.
 *
 * Uses the write client (no CDN) so drafts and recently updated documents
 * are always visible to admins.
 *
 * Requirements: 9.10
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface BlogPostSummary {
  _id: string
  title: string
  slug: string | null
  excerpt: string | null
  category: string | null
  primaryKeyword: string | null
  editorialStatus: 'draft' | 'inReview' | 'approved' | 'published' | 'rejected'
  publishedAt: string | null
  scheduledPublishAt: string | null
  _createdAt: string
  _updatedAt: string
  qualityChecks: QualityCheckResult[] | null
}

interface QualityCheckResult {
  name: string
  passed: boolean
  details: string | null
}

// ---------------------------------------------------------------------------
// Valid editorial status values
// ---------------------------------------------------------------------------

const VALID_STATUSES = new Set(['draft', 'inReview', 'approved', 'published', 'rejected'])

const DEFAULT_PAGE_SIZE = 20
const MAX_PAGE_SIZE = 100

// ---------------------------------------------------------------------------
// GET /api/content/articles
// ---------------------------------------------------------------------------

export async function GET(request: NextRequest): Promise<NextResponse> {
  // Auth check — requires content:read permission
  const denied = await requirePermission('content:read')(request)
  if (denied) return denied

  const { searchParams } = new URL(request.url)
  const statusParam = searchParams.get('status')
  const pageParam = parseInt(searchParams.get('page') ?? '1', 10)
  const limitParam = Math.min(
    parseInt(searchParams.get('limit') ?? String(DEFAULT_PAGE_SIZE), 10),
    MAX_PAGE_SIZE
  )

  if (statusParam && !VALID_STATUSES.has(statusParam)) {
    return NextResponse.json(
      {
        error: 'Invalid status value',
        allowed: Array.from(VALID_STATUSES),
      },
      { status: 400 }
    )
  }

  if (isNaN(pageParam) || pageParam < 1) {
    return NextResponse.json({ error: 'page must be a positive integer' }, { status: 400 })
  }

  if (isNaN(limitParam) || limitParam < 1) {
    return NextResponse.json({ error: 'limit must be a positive integer' }, { status: 400 })
  }

  const offset = (pageParam - 1) * limitParam

  // Build GROQ filter
  const filter = statusParam
    ? `_type == "blogPost" && editorialStatus == $status`
    : `_type == "blogPost"`

  // Count query
  const countQuery = `count(*[${filter}])`

  // Data query with pagination
  const dataQuery = `
    *[${filter}] | order(_createdAt desc) [${offset}...${offset + limitParam}] {
      _id,
      title,
      "slug": slug.current,
      excerpt,
      category,
      primaryKeyword,
      editorialStatus,
      publishedAt,
      scheduledPublishAt,
      _createdAt,
      _updatedAt,
      qualityChecks
    }
  `

  const params = statusParam ? { status: statusParam } : {}

  try {
    const [articles, total] = await Promise.all([
      sanityClient.fetch<BlogPostSummary[]>(dataQuery, params),
      sanityClient.fetch<number>(countQuery, params),
    ])

    return NextResponse.json({
      articles: articles ?? [],
      total: total ?? 0,
      page: pageParam,
      limit: limitParam,
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[GET /api/content/articles] Sanity fetch error:', message)
    return NextResponse.json({ error: 'Failed to fetch articles' }, { status: 500 })
  }
}
