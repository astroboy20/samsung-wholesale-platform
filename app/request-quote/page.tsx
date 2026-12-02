import PublicSite from '@/components/public-site'

export const dynamic = 'force-dynamic'

/**
 * Request a quote page.
 *
 * Reads `models` and `quantities` search params so that pre-population from
 * the catalogue (ProductCard, BulkEnquiry) works correctly.
 *
 * Example URL: /request-quote?models=Galaxy%20S24%2BGalaxy%20A55&quantities=10,5
 */
export default async function RequestQuotePage({
  searchParams,
}: {
  searchParams: Promise<{ models?: string; quantities?: string }>
}) {
  const { models, quantities } = await searchParams

  const initialModels = models
    ? models.split(',').map((m) => decodeURIComponent(m).trim()).filter(Boolean)
    : []

  const initialQuantities = quantities
    ? quantities.split(',').map((q) => parseInt(q.trim(), 10) || 1)
    : []

  return (
    <PublicSite
      page="request-quote"
      initialModels={initialModels}
      initialQuantities={initialQuantities}
    />
  )
}
