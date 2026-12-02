import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { createServerClient } from '@/lib/supabase/server'
import { ArticlePage } from '@/components/pages/ArticlePage'
import type { Article } from '@/lib/supabase/types'

// Revalidate every 10 minutes (ISR) — matches the blog listing cadence
export const revalidate = 600

type Props = { params: Promise<{ slug: string }> }

/** Generate per-article metadata for <head> */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params
  const supabase = await createServerClient()

  const { data } = await supabase
    .from('articles')
    .select('title, meta_description, featured_image_url')
    .eq('slug', slug)
    .eq('status', 'Published')
    .single()

  if (!data) return {}

  return {
    title: data.title,
    description: data.meta_description ?? undefined,
    openGraph: data.featured_image_url
      ? { images: [{ url: data.featured_image_url }] }
      : undefined,
  }
}

export default async function ArticleRoute({ params }: Props) {
  const { slug } = await params
  const supabase = await createServerClient()

  // Fetch the target article
  const { data: articleData } = await supabase
    .from('articles')
    .select('*')
    .eq('slug', slug)
    .eq('status', 'Published')
    .single()

  if (!articleData) {
    notFound()
  }

  const article = articleData as Article

  // Fetch up to 2 related articles in the same category, excluding this one
  const { data: relatedData } = await supabase
    .from('articles')
    .select(
      'id, slug, title, category, excerpt, published_at, estimated_read_time_min, featured_image_url, featured_image_url, body_md, meta_description, author, status, topic_id, quality_score, quality_checks, scheduled_at, refresh_flagged_at, created_at, updated_at'
    )
    .eq('status', 'Published')
    .eq('category', article.category)
    .neq('slug', slug)
    .order('published_at', { ascending: false })
    .limit(2)

  const related: Article[] = (relatedData ?? []) as Article[]

  // JSON-LD Article structured data
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: article.title,
    description: article.meta_description ?? article.excerpt,
    author: {
      '@type': 'Organization',
      name: article.author,
    },
    datePublished: article.published_at,
    dateModified: article.updated_at,
    image: article.featured_image_url ?? undefined,
    url: `${process.env.NEXT_PUBLIC_SITE_URL ?? ''}/blog/${article.slug}`,
  }

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <ArticlePage article={article} related={related} />
    </>
  )
}
