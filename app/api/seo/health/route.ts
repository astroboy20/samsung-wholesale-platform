import 'server-only'

import { NextRequest, NextResponse } from 'next/server'
import { sanityClient } from '@/lib/sanity/client'
import { requirePermission } from '@/lib/admin-auth'
import { runSeoHealthChecks, type ArticleForSeo, type SeoHealthReport } from '@/lib/seo-checks'

/**
 * GET /api/seo/health
 *
 * Returns per-article SEO health reports for all published blogPost documents
 * in Sanity. Each report includes the aggregate seo_health_score and the
 * result of each of the five on-page checks.
 *
 * The endpoint also accepts an optional ?threshold= query param (0–1,
 * default 0.8) and surfaces articles below that threshold in a
 * `failingArticles` array for the SEO Centre failing checks panel.
 *
 * Requirements: 10.3, 10.4
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface SanityBlogPost {
  _id: string
  title: string
  slug: string
  excerpt: string | null
  metaDescription: string | null
  body: string | null
  primaryKeyword: string | null
  publishedAt: string | null
}

export interface ArticleHealthResult {
  _id: string
  title: string
  slug: string
  primaryKeyword: string | null
  publishedAt: string | null
  report: SeoHealthReport
}

// ---------------------------------------------------------------------------
// GROQ query — fetch all published articles with fields needed for SEO checks
// ---------------------------------------------------------------------------

const HEALTH_CHECK_QUERY = `
  *[_type == "blogPost" && editorialStatus == "published"] {
    _id,
    title,
    "slug": slug.current,
    excerpt,
    metaDescription,
    "body": pt::text(body),
    primaryKeyword,
    publishedAt
  }
`

// ---------------------------------------------------------------------------
// Route handler
// ---------------------------------------------------------------------------

export async function GET(request: NextRequest): Promise<NextResponse> {
  const denied = await requirePermission('analytics:read')(request)
  if (denied) return denied

  const { searchParams } = request.nextUrl
  const rawThreshold = searchParams.get('threshold')
  const threshold = rawThreshold !== null ? parseFloat(rawThreshold) : 0.8

  if (isNaN(threshold) || threshold < 0 || threshold > 1) {
    return NextResponse.json(
      { error: 'threshold must be a number between 0 and 1' },
      { status: 400 }
    )
  }

  let posts: SanityBlogPost[]

  try {
    posts = await sanityClient.fetch<SanityBlogPost[]>(HEALTH_CHECK_QUERY)
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[GET /api/seo/health] Sanity fetch error:', message)
    return NextResponse.json({ error: 'Failed to fetch articles from Sanity' }, { status: 500 })
  }

  const results: ArticleHealthResult[] = (posts ?? []).map((post) => {
    const article: ArticleForSeo = {
      title: post.title ?? '',
      metaDescription: post.metaDescription,
      body: post.body ?? '',
      slug: post.slug ?? '',
    }
    return {
      _id: post._id,
      title: post.title ?? '',
      slug: post.slug ?? '',
      primaryKeyword: post.primaryKeyword ?? null,
      publishedAt: post.publishedAt ?? null,
      report: runSeoHealthChecks(article),
    }
  })

  // Sort by ascending score so the most problematic articles appear first
  results.sort((a, b) => a.report.score - b.report.score)

  const failingArticles = results.filter((r) => r.report.score < threshold)
  const passingArticles = results.filter((r) => r.report.score >= threshold)

  return NextResponse.json({
    total: results.length,
    threshold,
    failingCount: failingArticles.length,
    passingCount: passingArticles.length,
    failingArticles,
    passingArticles,
  })
}
