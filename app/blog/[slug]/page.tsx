import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { sanityReadClient } from '@/lib/sanity/client'
import { BLOG_POST_QUERY, BLOG_LIST_QUERY } from '@/lib/sanity/queries'
import type { SanityBlogPost, SanityBlogListItem } from '@/lib/sanity/types'
import { ArticlePage } from '@/components/pages/ArticlePage'
import type { Article } from '@/lib/supabase/types'

// Revalidate every 10 minutes (ISR)
export const revalidate = 600

type Props = { params: Promise<{ slug: string }> }

/** Map a Sanity blog post to the Article shape consumed by ArticlePage. */
function toArticle(post: SanityBlogPost): Article {
  return {
    id: post._id,
    slug: post.slug,
    title: post.title,
    category: post.category ?? '',
    excerpt: post.excerpt ?? '',
    // body_md is unused for Sanity posts — Portable Text is passed separately
    body_md: '',
    meta_description: post.metaDescription,
    estimated_read_time_min: null,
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

/** Generate static params from all published post slugs (optional optimisation). */
export async function generateStaticParams() {
  const posts: SanityBlogListItem[] = await sanityReadClient.fetch(
    BLOG_LIST_QUERY
  )
  return (posts ?? []).map(p => ({ slug: p.slug }))
}

/** Generate per-article <head> metadata. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params
  const post: SanityBlogPost | null = await sanityReadClient.fetch(
    BLOG_POST_QUERY,
    { slug }
  )

  if (!post || !['published', 'approved'].includes(post.editorialStatus)) return {}

  return {
    title: post.metaTitle ?? post.title,
    description: post.metaDescription ?? post.excerpt ?? undefined,
    openGraph: post.mainImage?.asset?.url
      ? { images: [{ url: post.mainImage.asset.url }] }
      : undefined,
  }
}

export default async function ArticleRoute({ params }: Props) {
  const { slug } = await params

  const post: SanityBlogPost | null = await sanityReadClient.fetch(
    BLOG_POST_QUERY,
    { slug }
  )

  // Return 404 if document not found or not yet published
  if (!post || !['published', 'approved'].includes(post.editorialStatus)) {
    notFound()
  }

  const article = toArticle(post)

  // Fetch related posts in the same category (up to 2), excluding this slug
  const allPosts: SanityBlogListItem[] = await sanityReadClient.fetch(
    BLOG_LIST_QUERY
  )
  const related: Article[] = (allPosts ?? [])
    .filter(p => p.slug !== slug && p.category === post.category)
    .slice(0, 2)
    .map(p => ({
      id: p._id,
      slug: p.slug,
      title: p.title,
      category: p.category ?? '',
      excerpt: p.excerpt ?? '',
      body_md: '',
      meta_description: p.metaDescription,
      estimated_read_time_min: null,
      featured_image_url: p.mainImage?.asset?.url ?? null,
      author: '',
      status: 'Published' as const,
      topic_id: null,
      quality_score: null,
      quality_checks: null,
      scheduled_at: null,
      published_at: p.publishedAt,
      refresh_flagged_at: null,
      created_at: p.publishedAt ?? new Date().toISOString(),
      updated_at: p.publishedAt ?? new Date().toISOString(),
    }))

  // JSON-LD Article structured data
  const jsonLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: post.title,
    description: post.metaDescription ?? post.excerpt,
    datePublished: post.publishedAt,
    image: post.mainImage?.asset?.url ?? undefined,
    url: `${process.env.NEXT_PUBLIC_SITE_URL ?? ''}/blog/${post.slug}`,
  }

  // If the post has FAQs, add a FAQPage graph alongside the Article
  const faqJsonLd =
    post.faqs && post.faqs.length > 0
      ? {
          '@context': 'https://schema.org',
          '@type': 'FAQPage',
          mainEntity: post.faqs.map(faq => ({
            '@type': 'Question',
            name: faq.question,
            acceptedAnswer: {
              '@type': 'Answer',
              text: faq.answer,
            },
          })),
        }
      : null

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      {faqJsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
        />
      )}
      <ArticlePage
        article={article}
        related={related}
        portableTextBody={post.body}
      />
    </>
  )
}
