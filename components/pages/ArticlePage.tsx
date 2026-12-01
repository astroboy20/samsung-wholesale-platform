import Link from 'next/link'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { motion } from 'framer-motion'
import { PageTransition, FadeUp, StaggerList, StaggerItem } from '@/components/motion'
import { Photo } from '@/components/ui/Photo'
import { SectionHeading } from '@/components/site/SectionHeading'
import { articles } from '@/lib/articles'

function ArticleCard({ article }: { article: typeof articles[number] }) {
  return (
    <motion.div whileHover={{ y: -3 }} transition={{ duration: 0.18 }}>
      <Link href={`/blog/${article.slug}`} className="article-card">
        <div className="article-image">
          <Photo src={article.image} alt={article.alt} sizes="(max-width: 760px) 90vw, 30vw" />
        </div>
        <span>{article.category}</span>
        <h3>{article.title}</h3>
        <small>{article.date} · {article.read}</small>
      </Link>
    </motion.div>
  )
}

export function ArticlePage({ slug }: { slug: string }) {
  const article   = articles.find(a => a.slug === slug) ?? articles[0]
  const related   = articles.filter(a => a.slug !== article.slug && a.category === article.category).slice(0, 2)
  const suggested = related.length ? related : articles.filter(a => a.slug !== article.slug).slice(0, 2)

  return (
    <PageTransition>
      <main className="inner-page wrap article-page">
        <FadeUp className="article-body">
          <Link className="back-link" href="/blog"><ArrowLeft size={14} /> Insights</Link>
          <span className="article-meta">{article.category} · {article.date}</span>
          <h1>{article.title}</h1>
          <p className="article-deck">{article.excerpt}</p>
          <div className="article-cover">
            <Photo src={article.image} alt={article.alt} priority sizes="(max-width: 760px) 100vw, 72vw" />
          </div>

          <div className="article-reading-layout">
            <nav className="article-toc" aria-label="On this page">
              <strong>Contents</strong>
              {article.sections.map((section, i) => (
                <a key={section.heading} href={`#section-${i + 1}`}>{section.heading}</a>
              ))}
            </nav>

            <div className="article-content">
              {article.sections.map((section, i) => (
                <section key={section.heading} id={`section-${i + 1}`}>
                  <h2>{section.heading}</h2>
                  <p>{section.body}</p>
                </section>
              ))}
              <h2>Buyer questions</h2>
              <h3>What should be confirmed before an order?</h3>
              <p>Confirm models, storage, available quantities, condition definitions, pricing and delivery in the quotation for your batch.</p>
              <h3>Does a stock listing guarantee availability?</h3>
              <p>No. Catalogue availability can change and is reconfirmed before any order is agreed.</p>
              <Link className="text-link" href="/wholesale-stock">Explore available stock <ArrowRight size={14} /></Link>
            </div>
          </div>
        </FadeUp>

        <FadeUp className="related-articles">
          <SectionHeading title="Keep reading" href="/blog" action="All insights" />
          <StaggerList className="article-grid">
            {suggested.map(item => (
              <StaggerItem key={item.slug}>
                <ArticleCard article={item} />
              </StaggerItem>
            ))}
          </StaggerList>
        </FadeUp>

        <FadeUp className="article-cta">
          <h2>Have a batch in mind?</h2>
          <Link className="button" href="/request-quote">Request a quotation <ArrowRight size={14} /></Link>
        </FadeUp>
      </main>
    </PageTransition>
  )
}
