import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { google } from 'googleapis'
import { sanityClient } from '@/lib/sanity/client'
import { requirePermission } from '@/lib/admin-auth'
import { getGoogleAuthClient } from '@/lib/google/auth'

/**
 * GET /api/analytics/content-performance?startDate=YYYY-MM-DD&endDate=YYYY-MM-DD
 *
 * Returns per-article organic performance metrics from GSC.
 * Fetches published articles from Sanity + GSC keyword data, then joins them
 * by matching primaryKeyword words against GSC query strings.
 *
 * Requirements: 16.4
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface GscRow {
  keyword: string
  impressions: number
  clicks: number
  position: number
}

interface SanityArticle {
  _id: string
  title: string
  slug: string
  primaryKeyword: string | null
  publishedAt: string | null
}

export interface ArticlePerformance {
  _id: string
  title: string
  slug: string
  primaryKeyword: string | null
  publishedAt: string | null
  total_impressions: number
  total_clicks: number
  avg_position: number | null
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Resolves the GSC site URL: settings row `gsc_site_url` first (editable
 * from the admin Settings panel), env var GSC_SITE_URL as fallback.
 */
async function resolveGscSiteUrl(): Promise<string> {
  try {
    const { createServerClient } = await import('@/lib/supabase/server')
    const supabase = createServerClient()
    const { data } = await supabase
      .from('settings')
      .select('value_text')
      .eq('key', 'gsc_site_url')
      .single()
    const fromSettings = (data?.value_text ?? '').trim()
    if (fromSettings) return fromSettings
  } catch {
    // Fall through to the env var
  }
  return (process.env.GSC_SITE_URL ?? '').trim()
}

const dateRegex = /^\d{4}-\d{2}-\d{2}$/

const paramsSchema = z.object({
  startDate: z.string().regex(dateRegex, 'startDate must be YYYY-MM-DD'),
  endDate: z.string().regex(dateRegex, 'endDate must be YYYY-MM-DD'),
})

function isoDateString(date: Date): string {
  return date.toISOString().slice(0, 10)
}

function defaultStartDate(): string {
  const d = new Date()
  d.setDate(d.getDate() - 28)
  return isoDateString(d)
}

function defaultEndDate(): string {
  const d = new Date()
  d.setDate(d.getDate() - 1)
  return isoDateString(d)
}

// ---------------------------------------------------------------------------
// GROQ query
// ---------------------------------------------------------------------------

const PUBLISHED_POSTS_QUERY = `
  *[_type == "blogPost" && editorialStatus == "published"] {
    _id,
    title,
    "slug": slug.current,
    primaryKeyword,
    publishedAt,
    editorialStatus
  }
`

// ---------------------------------------------------------------------------
// Route handler
// ---------------------------------------------------------------------------

export async function GET(request: NextRequest): Promise<NextResponse> {
  const denied = await requirePermission('analytics:read')(request)
  if (denied) return denied

  const { searchParams } = request.nextUrl
  const rawStart = searchParams.get('startDate') ?? defaultStartDate()
  const rawEnd = searchParams.get('endDate') ?? defaultEndDate()

  const parsed = paramsSchema.safeParse({ startDate: rawStart, endDate: rawEnd })
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.errors[0]?.message ?? 'Invalid date parameters' },
      { status: 400 }
    )
  }

  const { startDate, endDate } = parsed.data

  // ── Fetch GSC keyword rows ────────────────────────────────────────────────

  let gscRows: GscRow[] = []
  const siteUrl = await resolveGscSiteUrl()

  if (siteUrl) {
    try {
      const auth = getGoogleAuthClient()
      const searchconsole = google.webmasters({ version: 'v3', auth })

      const response = await searchconsole.searchanalytics.query({
        siteUrl,
        requestBody: {
          startDate,
          endDate,
          dimensions: ['query'],
          rowLimit: 1000,
        },
      })

      gscRows = (response.data.rows ?? []).map((row) => ({
        keyword: (row.keys ?? [])[0] ?? '',
        impressions: row.impressions ?? 0,
        clicks: row.clicks ?? 0,
        position: row.position ?? 0,
      }))
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      console.error('[GET /api/analytics/content-performance] GSC error:', message)
      // Return empty results with a warning — don't fail the whole request
      return NextResponse.json({
        articles: [],
        dateRange: { startDate, endDate },
        error: `GSC unavailable: ${message}`,
      })
    }
  } else {
    return NextResponse.json({
      articles: [],
      dateRange: { startDate, endDate },
      error: 'GSC site URL is not configured — set it in Admin Settings (Google Search Console Site URL) or as GSC_SITE_URL',
    })
  }

  // ── Fetch published articles from Sanity ─────────────────────────────────

  let articles: SanityArticle[] = []
  try {
    articles = await sanityClient.fetch<SanityArticle[]>(PUBLISHED_POSTS_QUERY)
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[GET /api/analytics/content-performance] Sanity error:', message)
    return NextResponse.json({ error: 'Failed to fetch articles from Sanity' }, { status: 500 })
  }

  // ── Match GSC rows to articles ───────────────────────────────────────────

  const results: ArticlePerformance[] = articles.map((article) => {
    const keywords = article.primaryKeyword
      ? article.primaryKeyword
          .toLowerCase()
          .split(/\s+/)
          .filter((w) => w.length >= 3)
      : []

    // Find GSC rows whose keyword contains any word from primaryKeyword
    const matchingRows = keywords.length > 0
      ? gscRows.filter((row) =>
          keywords.some((kw) => row.keyword.toLowerCase().includes(kw))
        )
      : []

    const total_impressions = matchingRows.reduce((s, r) => s + r.impressions, 0)
    const total_clicks = matchingRows.reduce((s, r) => s + r.clicks, 0)

    // Weighted average position (weighted by impressions)
    let avg_position: number | null = null
    if (matchingRows.length > 0) {
      const totalImp = matchingRows.reduce((s, r) => s + r.impressions, 0)
      if (totalImp > 0) {
        avg_position =
          matchingRows.reduce((s, r) => s + r.position * r.impressions, 0) / totalImp
      } else {
        avg_position =
          matchingRows.reduce((s, r) => s + r.position, 0) / matchingRows.length
      }
    }

    return {
      _id: article._id,
      title: article.title,
      slug: article.slug,
      primaryKeyword: article.primaryKeyword,
      publishedAt: article.publishedAt,
      total_impressions,
      total_clicks,
      avg_position,
    }
  })

  // Sort by total_impressions descending
  results.sort((a, b) => b.total_impressions - a.total_impressions)

  return NextResponse.json({
    articles: results,
    dateRange: { startDate, endDate },
  })
}
