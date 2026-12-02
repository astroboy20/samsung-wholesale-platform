import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

const BASE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://boadel.com'

/** Static public pages that are always included in the sitemap */
const STATIC_PAGES = [
  { path: '', priority: '1.0', changefreq: 'weekly' },
  { path: '/wholesale-stock', priority: '0.9', changefreq: 'daily' },
  { path: '/blog', priority: '0.8', changefreq: 'daily' },
  { path: '/about', priority: '0.6', changefreq: 'monthly' },
  { path: '/contact', priority: '0.6', changefreq: 'monthly' },
  { path: '/request-quote', priority: '0.7', changefreq: 'monthly' },
  { path: '/privacy-policy', priority: '0.3', changefreq: 'yearly' },
  { path: '/terms-of-service', priority: '0.3', changefreq: 'yearly' },
]

function urlEntry(
  loc: string,
  lastmod: string,
  changefreq: string,
  priority: string
): string {
  return `  <url>
    <loc>${loc}</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>${changefreq}</changefreq>
    <priority>${priority}</priority>
  </url>`
}

export async function GET() {
  const supabase = await createServerClient()
  const now = new Date().toISOString().split('T')[0]

  // Fetch all published articles for their slugs and last-modified dates
  const { data: articles } = await supabase
    .from('articles')
    .select('slug, published_at, updated_at')
    .eq('status', 'Published')
    .order('published_at', { ascending: false })

  const staticEntries = STATIC_PAGES.map(p =>
    urlEntry(`${BASE_URL}${p.path}`, now, p.changefreq, p.priority)
  )

  const articleEntries = (articles ?? []).map(a => {
    const lastmod = (a.updated_at ?? a.published_at ?? now).split('T')[0]
    return urlEntry(`${BASE_URL}/blog/${a.slug}`, lastmod, 'weekly', '0.7')
  })

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${[...staticEntries, ...articleEntries].join('\n')}
</urlset>`

  return new NextResponse(xml, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      // Refresh within 10 minutes of a new publication
      'Cache-Control': 's-maxage=600, stale-while-revalidate=60',
    },
  })
}
