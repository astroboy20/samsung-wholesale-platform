import { createServerClient } from '@/lib/supabase/server'
import PublicSite from '@/components/public-site'
import type { Device } from '@/lib/supabase/types'

export const dynamic = 'force-dynamic'

export default async function WholesaleStockPage({
  searchParams,
}: {
  searchParams: Promise<{ series?: string }>
}) {
  const { series } = await searchParams
  const supabase = await createServerClient()

  const { data } = await supabase
    .from('devices')
    .select('*')
    .neq('status', 'Archived')
    .order('series')

  const devices: Device[] = data ?? []

  return (
    <PublicSite
      page="wholesale-stock"
      initialSeries={series ?? ''}
      devices={devices}
    />
  )
}
