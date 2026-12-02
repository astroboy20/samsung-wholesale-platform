'use client'

import Link from 'next/link'
import { useState } from 'react'
import { ArrowLeft, ArrowRight, Search } from 'lucide-react'
import { motion } from 'framer-motion'
import { PageTransition, FadeUp, StaggerList, StaggerItem } from '@/components/motion'
import { Photo } from '@/components/ui/Photo'
import { SectionHeading } from '@/components/site/SectionHeading'
import type { Article } from '@/lib/supabase/types'

/** Format an ISO date string to a readable label, e.g. "14 Nov 2026" */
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

export function BlogPage({ articles }: { articles: Article[] }) {
  const [query, setQuery]      = useState('')
  const [topic, setTopic]      = useState('All topics')
  const [currentPage, setPage] = useState(1)

  const topics = ['All topics', ...Array.from(new Set(articles.map(a => a.category)))]

  const filtered = articles.filter(a =>
    (topic === 'All topics' || a.category === topic) &&
    `${a.title} ${a.category} ${a.excerpt}`.toLowerCase().includes(query.toLowerCase())
  )

  const pageSize = 6
  const visible  = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize)
  const maxPage  = Math.max(1, Math.ceil(filtered.length / pageSize))
  const featured = articles[0]

  return (
    <PageTransition>
      <main className="inner-page wrap blog-page">
        <FadeUp className="page-intro">
          <h1>Notes for the trade.</h1>
        </FadeUp>

        {/* Featured article */}
        {featured && (
          <FadeUp>
            <motion.div
              whileHover={{ boxShadow: '0 8px 32px rgba(7,27,70,.1)' }}
              transition={{ duration: 0.2 }}
            >
              <Link className="featured-article" href={`/blog/${featured.slug}`}>
                {featured.featured_image_url && (
                  <div className="featured-article-photo">
                    <Photo
                      src={featured.featured_image_url}
                      alt={featured.title}
                      sizes="(max-width: 760px) 100vw, 55vw"
                    />
                  </div>
                )}
                <div>
                  <span>{featured.category}</span>
                  <h2>{featured.title}</h2>
                  <span className="text-link">
                    Read <ArrowRight size={14} />
                  </span>
                </div>
              </Link>
            </motion.div>
          </FadeUp>
        )}

        {/* Listing */}
        <FadeUp className="blog-listing">
          <div className="blog-tools">
            <label className="search-field">
              <Search size={15} />
              <input
                aria-label="Search"
                placeholder="Search"
                value={query}
                onChange={e => {
                  setQuery(e.target.value)
                  setPage(1)
                }}
              />
            </label>
            <div className="blog-topics" aria-label="Filter by topic">
              {topics.map(item => (
                <button
                  key={item}
                  onClick={() => {
                    setTopic(item)
                    setPage(1)
                  }}
                  className={topic === item ? 'filter-chip active' : 'filter-chip'}
                >
                  {item}
                </button>
              ))}
            </div>
          </div>

          <StaggerList className="article-grid blog-grid">
            {visible.map(article => (
              <StaggerItem key={article.slug}>
                <ArticleCard article={article} />
              </StaggerItem>
            ))}
          </StaggerList>

          {visible.length === 0 && (
            <div className="empty-results">
              <strong>No articles match.</strong>
              <button
                onClick={() => {
                  setQuery('')
                  setTopic('All topics')
                }}
              >
                Clear
              </button>
            </div>
          )}

          <nav className="pagination" aria-label="Pages">
            <button disabled={currentPage <= 1} onClick={() => setPage(p => p - 1)}>
              <ArrowLeft size={14} /> Previous
            </button>
            <span>
              {currentPage} / {maxPage}
            </span>
            <button disabled={currentPage >= maxPage} onClick={() => setPage(p => p + 1)}>
              Next <ArrowRight size={14} />
            </button>
          </nav>
        </FadeUp>
      </main>
    </PageTransition>
  )
}
