import SEOCentre from '@/components/admin/SEOCentre'

/**
 * SEO Centre admin page — Server Component shell.
 *
 * Data fetching is handled inside `SEOCentre` (a Client Component) via
 * /api/analytics?type=seo and /api/seo/health so the panel can support
 * interactive date range filtering without a full page reload.
 *
 * Requirements: 10.1–10.4
 */
export default function SeoPage() {
  return <SEOCentre />
}
