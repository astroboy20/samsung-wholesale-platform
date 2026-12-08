'use client'

import Link from 'next/link'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { motion } from 'framer-motion'
import { PortableText } from '@portabletext/react'
import { PageTransition, FadeUp, StaggerList, StaggerItem } from '@/components/motion'
import { Photo } from '@/components/ui/Photo'
import { SectionHeading } from '@/components/site/SectionHeading'
import type { Article } from '@/lib/supabase/types'

function formatDate(iso: string | null): string {
  if (!iso) return ''
  return new Date(iso).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
}

function ArticleCard({ article }: { article: Article }) {
  const readLabel = article.estimated_read_time_min
    ? `${article.estimated_read_time_min} min read`
    : ''

  return (
    <motion.div whileHover={{ y: -3 }} transition={{ duration: 0.18 }}>
      <Link href={`/blog/${article.slug}`} className="article-card">
        {article.featured_image_url && (
          <div className="article-image">
            <Photo
              src={article.featured_image_url}
              alt={article.title}
              sizes="(max-width: 760px) 90vw, 30vw"
            />
          </div>
        )}
        <span>{article.category}</span>
        <h3>{article.title}</h3>
        <small>
          {formatDate(article.published_at)}
          {readLabel ? ` · ${readLabel}` : ''}
        </small>
      </Link>
    </motion.div>
  )
}

export function ArticlePage({
  article,
  related,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  portableTextBody,
}: {
  article: Article
  related: Article[]
  // Portable Text block array from Sanity; when provided it takes precedence
  // over article.body_md (which may be an empty string for Sanity-sourced posts)
  portableTextBody?: any[] | null
}) {
  const readLabel = article.estimated_read_time_min
    ? `${article.estimated_read_time_min} min read`
    : ''

  return (
    <PageTransition>
      <main className="inner-page wrap article-page">
        <FadeUp className="article-body">
          <Link className="back-link" href="/blog">
            <ArrowLeft size={14} /> Insights
          </Link>
          <span className="article-meta">
            {article.category} · {formatDate(article.published_at)}
            {readLabel ? ` · ${readLabel}` : ''}
          </span>
          <h1>{article.title}</h1>
          <p className="article-deck">{article.excerpt}</p>

          {article.featured_image_url && (
            <div className="article-cover">
              <Photo
                src={article.featured_image_url}
                alt={article.title}
                priority
                sizes="(max-width: 760px) 100vw, 72vw"
              />
            </div>
          )}

          <div className="article-reading-layout">
            <div className="article-content prose">
              {portableTextBody && portableTextBody.length > 0 ? (
                <PortableText value={portableTextBody} />
              ) : (
                <div dangerouslySetInnerHTML={{ __html: article.body_md }} />
              )}
            </div>
          </div>
        </FadeUp>

        {related.length > 0 && (
          <FadeUp className="related-articles">
            <SectionHeading title="Keep reading" href="/blog" action="All insights" />
            <StaggerList className="article-grid">
              {related.map(item => (
                <StaggerItem key={item.slug}>
                  <ArticleCard article={item} />
                </StaggerItem>
              ))}
            </StaggerList>
          </FadeUp>
        )}

        <FadeUp className="article-cta">
          <h2>Have a batch in mind?</h2>
          <Link className="button" href="/request-quote">
            Request a quotation <ArrowRight size={14} />
          </Link>
        </FadeUp>
      </main>
    </PageTransition>
  )
}
