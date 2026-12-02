import PublicSite from '@/components/public-site'
import { createServerClient } from '@/lib/supabase/server'
import type { Device } from '@/lib/supabase/types'

export const dynamic = 'force-dynamic'

export default async function RootPage() {
  const supabase = await createServerClient()
  const { data } = await supabase
    .from('devices')
    .select('*')
    .neq('status', 'Archived')
    .order('series')

  const devices: Device[] = data ?? []

  return <PublicSite page="home" devices={devices} />
}
