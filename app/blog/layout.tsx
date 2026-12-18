import { SiteHeader } from '@/components/site/SiteHeader'
import { SiteFooter } from '@/components/site/SiteFooter'

export default function BlogLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <>
      <SiteHeader page="blog" />
      <main>{children}</main>
      <SiteFooter />
    </>
  )
}
