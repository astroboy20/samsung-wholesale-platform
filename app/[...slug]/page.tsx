import { notFound } from 'next/navigation'
import AdminWorkspace from '@/components/admin-workspace'
import PublicSite from '@/components/public-site'
import { createServerClient } from '@/lib/supabase/server'
import type { Device } from '@/lib/supabase/types'

const publicPages = ['wholesale-stock', 'about', 'contact', 'request-quote', 'blog']

export default async function RoutedPage({ params, searchParams }: { params: Promise<{ slug: string[] }>; searchParams: Promise<{ models?: string; quantities?: string; series?: string }> }) {
  const [{ slug }, query] = await Promise.all([params, searchParams])
  const path = slug.join('/')

  if (slug[0] === 'admin') return <AdminWorkspace section={slug.slice(1).join('/') || 'overview'} />

  if (path === 'wholesale-stock') {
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
        initialSeries={query.series || ''}
        devices={devices}
      />
    )
  }

  if (publicPages.includes(path)) return <PublicSite page={path} initialModels={query.models?.split(',').filter(Boolean) || []} initialQuantities={query.quantities?.split(',').map(value => Number(value)) || []} initialSeries={query.series || ''} />
  notFound()
}
