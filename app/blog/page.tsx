import { createServerClient } from '@/lib/supabase/server'
import { BlogPage } from '@/components/pages/BlogPage'
import type { Article } from '@/lib/supabase/types'

// Revalidate every 10 minutes (ISR)
export const dynamic = 'force-dynamic'

export const metadata = {
  title: 'Insights',
  description:
    'Practical guides and market insights for wholesale Samsung buyers.',
}

export default async function BlogListPage() {
  const supabase = await createServerClient()

  const { data } = await supabase
    .from('articles')
    .select(
      'id, slug, title, category, excerpt, published_at, estimated_read_time_min, featured_image_url'
    )
    .eq('status', 'Published')
    .order('published_at', { ascending: false })

  const articles: Article[] = (data ?? []) as Article[]

  return <BlogPage articles={articles} />
}
