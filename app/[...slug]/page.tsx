import { notFound } from 'next/navigation'
import AdminWorkspace from '@/components/admin-workspace'
import PublicSite from '@/components/public-site'

const publicPages = ['wholesale-stock', 'about', 'contact', 'request-quote', 'blog']

export default async function RoutedPage({ params }: { params: Promise<{ slug: string[] }> }) {
  const { slug } = await params
  const path = slug.join('/')
  if (slug[0] === 'admin') return <AdminWorkspace section={slug.slice(1).join('/') || 'overview'} />
  if (publicPages.includes(path)) return <PublicSite page={path} />
  if (path.startsWith('blog/')) return <PublicSite page="article" />
  notFound()
}
