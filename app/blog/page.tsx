import { sanityReadClient } from '@/lib/sanity/client'
import { BLOG_LIST_QUERY } from '@/lib/sanity/queries'
import type { SanityBlogListItem } from '@/lib/sanity/types'
import { BlogPage } from '@/components/pages/BlogPage'
import type { Article } from '@/lib/supabase/types'

// Revalidate every 10 minutes (ISR)
export const revalidate = 600

export const metadata = {
  title: 'Insights',
  description:
    'Practical guides and market insights for wholesale Samsung buyers.',
}

/**
 * Map a Sanity blog list item to the Article shape consumed by BlogPage.
 * Sanity stores images in mainImage.asset.url; the existing UI expects
 * a flat featured_image_url string.
 */
function toArticle(post: SanityBlogListItem): Article {
  return {
    // Sanity uses string _id; cast to satisfy the id field
    id: post._id,
    slug: post.slug,
    title: post.title,
    category: post.category ?? '',
    excerpt: post.excerpt ?? '',
    // Portable Text body is not needed for the list view
    body_md: '',
    meta_description: post.metaDescription,
    // Sanity does not store read time — omit
    estimated_read_time_min: null,
    // Resolve Sanity image asset URL
    featured_image_url: post.mainImage?.asset?.url ?? null,
    author: '',
    status: 'Published',
    topic_id: null,
    quality_score: null,
    quality_checks: null,
    scheduled_at: null,
    published_at: post.publishedAt,
    refresh_flagged_at: null,
    created_at: post.publishedAt ?? new Date().toISOString(),
    updated_at: post.publishedAt ?? new Date().toISOString(),
  }
}

export default async function BlogListPage() {
  const posts: SanityBlogListItem[] = await sanityReadClient.fetch(
    BLOG_LIST_QUERY
  )

  const articles: Article[] = (posts ?? []).map(toArticle)

  return <BlogPage articles={articles} />
}
