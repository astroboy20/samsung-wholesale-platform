'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { ArrowDownRight, ArrowLeft, ArrowRight, Check, ChevronDown, Menu, Search, X } from 'lucide-react'
import { articles } from '@/lib/articles'
import { media } from '@/lib/media'

const phones = [
  { model: 'Galaxy S24 Ultra', storage: '256 GB', grade: 'Grade A', qty: 148, series: 'S Series', image: media.products.s24Ultra },
  { model: 'Galaxy S23 Ultra', storage: '256 GB', grade: 'Grade A', qty: 92, series: 'S Series', image: media.products.s23Ultra },
  { model: 'Galaxy S23', storage: '128 GB', grade: 'Grade B', qty: 214, series: 'S Series', image: media.products.s23 },
  { model: 'Galaxy A54 5G', storage: '128 GB', grade: 'Grade A', qty: 176, series: 'A Series', image: media.products.a54 },
  { model: 'Galaxy A34 5G', storage: '128 GB', grade: 'Grade B', qty: 305, series: 'A Series', image: media.products.a34 },
  { model: 'Galaxy Z Flip5', storage: '256 GB', grade: 'Grade A', qty: 38, series: 'Z Series', image: media.products.zFlip5 },
]

function Photo({ src, alt, className = '', priority = false, sizes = '100vw' }: { src: string; alt: string; className?: string; priority?: boolean; sizes?: string }) {
  const [image, setImage] = useState(src)
  return <Image src={image} alt={alt} fill priority={priority} loading={priority ? 'eager' : 'lazy'} sizes={sizes} unoptimized className={className} onError={() => image !== media.fallback && setImage(media.fallback)} />
}

function Header() {
  const [open, setOpen] = useState(false)
  return (
    <header className="site-header">
      <Link href="/" className="wordmark" aria-label="Boadel home">
        <Image src="/logo.png" alt="Boadel" width={110} height={36} unoptimized style={{ objectFit: 'contain', display: 'block' }} />
      </Link>
      <button className="mobile-menu" aria-label={open ? 'Close menu' : 'Open menu'} aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? <X size={20} /> : <Menu size={20} />}
      </button>
      <nav className={open ? 'public-nav nav-open' : 'public-nav'} aria-label="Main navigation">
        <Link onClick={() => setOpen(false)} href="/wholesale-stock">Stock</Link>
        <Link onClick={() => setOpen(false)} href="/about">About</Link>
        <Link onClick={() => setOpen(false)} href="/blog">Insights</Link>
        <Link onClick={() => setOpen(false)} href="/contact">Contact</Link>
        <Link onClick={() => setOpen(false)} className="button button-small" href="/request-quote">Request a quote <ArrowRight size={14} /></Link>
      </nav>
    </header>
  )
}

function ProductCard({ phone, compact = false }: { phone: typeof phones[number]; compact?: boolean }) {
  return (
    <article className={`stock-card reveal ${compact ? 'stock-card-compact' : ''}`}>
      <Link className="stock-photo" href={`/request-quote?models=${encodeURIComponent(phone.model)}`} aria-label={`Request pricing for ${phone.model}`}>
        <Photo src={phone.image} alt={phone.model} sizes="(max-width: 760px) 80vw, (max-width: 1100px) 35vw, 22vw" />
      </Link>
      <div className="stock-card-info">
        <h3>{phone.model}</h3>
        <p>{phone.storage} · {phone.grade}</p>
        <div className="stock-card-bottom">
          <span><strong>{phone.qty}</strong> units</span>
          <Link className="text-link" href={`/request-quote?models=${encodeURIComponent(phone.model)}`}>Quote <ArrowRight size={13} /></Link>
        </div>
      </div>
    </article>
  )
}

function ProductList({ compact = false, initialSeries = 'All series' }: { compact?: boolean; initialSeries?: string }) {
  const [query, setQuery] = useState('')
  const [series, setSeries] = useState(initialSeries)
  const [storage, setStorage] = useState('Any storage')
  const [grade, setGrade] = useState('Any grade')
  const [availability, setAvailability] = useState('Any availability')
  const [sort, setSort] = useState('Featured')
  const [selected, setSelected] = useState<Record<string, number>>({})
  const filtered = useMemo(() => {
    const result = phones.filter(phone => phone.model.toLowerCase().includes(query.toLowerCase()) && (series === 'All series' || phone.series === series) && (storage === 'Any storage' || phone.storage === storage) && (grade === 'Any grade' || phone.grade === grade) && (availability === 'Any availability' || (availability === 'In stock' ? phone.qty > 0 : phone.qty >= 100)))
    if (sort === 'Name A–Z') return result.sort((a, b) => a.model.localeCompare(b.model))
    if (sort === 'Quantity: high to low') return result.sort((a, b) => b.qty - a.qty)
    if (sort === 'Quantity: low to high') return result.sort((a, b) => a.qty - b.qty)
    return result
  }, [query, series, storage, grade, availability, sort])
  const updateSelected = (model: string, amount: number) => setSelected(current => ({ ...current, [model]: Math.max(0, Math.min(phones.find(phone => phone.model === model)?.qty ?? 0, (current[model] ?? 0) + amount)) }))
  const chosen = Object.entries(selected).filter(([, qty]) => qty > 0)
  return <div className="catalogue-area" id="catalogue">
    {!compact && <div className="catalogue-toolbar catalogue-toolbar-expanded"><label className="search-field"><Search size={17} /><input aria-label="Search Samsung models" placeholder="Search Samsung models" value={query} onChange={event => setQuery(event.target.value)} /></label><label className="catalog-filter"><span>Series</span><select value={series} onChange={event => setSeries(event.target.value)}><option>All series</option><option>S Series</option><option>A Series</option><option>Z Series</option><option>FE Series</option></select><ChevronDown size={13} /></label><label className="catalog-filter"><span>Storage</span><select value={storage} onChange={event => setStorage(event.target.value)}><option>Any storage</option><option>128 GB</option><option>256 GB</option></select><ChevronDown size={13} /></label><label className="catalog-filter"><span>Condition</span><select value={grade} onChange={event => setGrade(event.target.value)}><option>Any grade</option><option>Grade A</option><option>Grade B</option></select><ChevronDown size={13} /></label><label className="catalog-filter"><span>Availability</span><select value={availability} onChange={event => setAvailability(event.target.value)}><option>Any availability</option><option>In stock</option><option>100+ units</option></select><ChevronDown size={13} /></label><label className="catalog-filter catalog-sort"><span>Sort</span><select value={sort} onChange={event => setSort(event.target.value)}><option>Featured</option><option>Name A–Z</option><option>Quantity: high to low</option><option>Quantity: low to high</option></select><ChevronDown size={13} /></label></div>}
    <div className="stock-grid">{filtered.slice(0, compact ? 4 : undefined).map(phone => <ProductCard key={phone.model} phone={phone} compact={compact} />)}</div>
    {filtered.length === 0 && <div className="empty-results"><strong>No matching models</strong><span>Try changing your search or filters.</span><button onClick={() => { setQuery(''); setSeries('All series'); setStorage('Any storage'); setGrade('Any grade'); setAvailability('Any availability') }}>Clear filters</button></div>}
    {!compact && <div className="bulk-select-panel"><div><strong>{chosen.reduce((total, [, qty]) => total + qty, 0)} units selected</strong><p>{chosen.length ? chosen.map(([model, qty]) => `${model} × ${qty}`).join(' · ') : 'Select models below to build a multi-model request.'}</p></div><div className="bulk-select-actions">{filtered.map(phone => <div className="select-stepper" key={phone.model} aria-label={`${phone.model} quantity`}><span>{phone.model.replace('Galaxy ', '')}</span><button type="button" aria-label={`Remove one ${phone.model}`} onClick={() => updateSelected(phone.model, -1)} disabled={!selected[phone.model]}>−</button><output aria-live="polite">{selected[phone.model] || 0}</output><button type="button" aria-label={`Add one ${phone.model}`} onClick={() => updateSelected(phone.model, 1)} disabled={(selected[phone.model] || 0) >= phone.qty}>+</button></div>)}</div><Link className={chosen.length ? 'button' : 'button button-muted'} href={chosen.length ? `/request-quote?models=${encodeURIComponent(chosen.map(([model]) => model).join(','))}&quantities=${chosen.map(([, quantity]) => quantity).join(',')}` : '#catalogue'}>Continue to quote <ArrowRight size={14} /></Link></div>}
  </div>
}

function QuoteForm({ initialModels = [], initialQuantities = [], contactMode = false }: { initialModels?: string[]; initialQuantities?: number[]; contactMode?: boolean }) {
  const [sent, setSent] = useState(false)
  const [lines, setLines] = useState<Record<string, { quantity: string; grade: string }>>(() => Object.fromEntries(initialModels.map((model, index) => { const phone = phones.find(item => item.model === model); const quantity = initialQuantities[index]; return phone ? [model, { quantity: String(Number.isInteger(quantity) && quantity > 0 ? Math.min(phone.qty, quantity) : 1), grade: 'Any grade' }] : null }).filter(Boolean) as [string, { quantity: string; grade: string }][]))
  const updateLine = (model: string, value: { quantity: string; grade: string } | null) => setLines(current => { const next = { ...current }; if (value) next[model] = value; else delete next[model]; return next })
  const chosen = Object.entries(lines)
  if (sent) return (
    <div className="form-success" role="status">
      <span><Check size={20} /></span>
      <h2>Enquiry sent.</h2>
      <p>We&apos;ll review your request and be in touch with availability and pricing.</p>
      <Link className="text-link" href="/wholesale-stock">Back to stock <ArrowRight size={14} /></Link>
    </div>
  )
  return <form className={`quote-form ${contactMode ? 'contact-form' : ''}`} onSubmit={event => { event.preventDefault(); setSent(true) }}><div className="form-grid"><label>Full name<input required name="name" autoComplete="name" placeholder="Your name" /></label><label>Business name<input required name="business" autoComplete="organization" placeholder="Company name" /></label><label>Work email<input required name="email" type="email" autoComplete="email" placeholder="you@company.com" /></label><label>Phone<input name="phone" type="tel" autoComplete="tel" placeholder="Include country code" /></label><label>Country<select required name="country" defaultValue=""><option value="" disabled>Select destination</option><option>United Kingdom</option><option>United States</option><option>United Arab Emirates</option><option>Other</option></select></label>{contactMode ? <label>Enquiry type<select required name="enquiry" defaultValue=""><option value="" disabled>Select an enquiry</option><option>Wholesale stock</option><option>Business account</option><option>General enquiry</option></select></label> : <label>Delivery destination<input name="destination" placeholder="City or postcode" /></label>}</div>
    {!contactMode && <fieldset className="quote-models"><legend>Models &amp; quantities</legend>{phones.map(phone => { const selected = Boolean(lines[phone.model]); return <div className={selected ? 'quote-model selected' : 'quote-model'} key={phone.model}><label className="quote-model-select"><input type="checkbox" checked={selected} onChange={event => updateLine(phone.model, event.target.checked ? { quantity: '1', grade: 'Any grade' } : null)} /><span className="quote-model-thumb"><Photo src={phone.image} alt="" sizes="56px" /></span><span className="quote-model-name"><b>{phone.model}</b><small>{phone.storage} · {phone.grade} · {phone.qty} units</small></span></label>{selected && <div className="quote-model-options"><label>Qty<input aria-label={`${phone.model} quantity`} required min="1" max={phone.qty} type="number" value={lines[phone.model].quantity} onChange={event => updateLine(phone.model, { ...lines[phone.model], quantity: event.target.value })} /></label><label>Grade<select aria-label={`${phone.model} grade`} value={lines[phone.model].grade} onChange={event => updateLine(phone.model, { ...lines[phone.model], grade: event.target.value })}><option>Any grade</option><option>Grade A</option><option>Grade B</option></select></label><button type="button" className="remove-quote-line" onClick={() => updateLine(phone.model, null)}>Remove</button></div>}</div>})}</fieldset>}
    {contactMode && <label className="contact-message-field">Message<textarea required name="message" rows={5} placeholder="Tell us a little about your enquiry" /></label>}
    {!contactMode && <div className="quote-summary" aria-live="polite"><strong>Your request</strong>{chosen.length ? <ul>{chosen.map(([model, item]) => <li key={model}><span>{model} · {item.grade}</span><strong>{item.quantity || 0} {item.quantity === '1' ? 'unit' : 'units'}</strong><button type="button" aria-label={`Remove ${model}`} onClick={() => updateLine(model, null)}>Remove</button></li>)}</ul> : <p>Select a model above.</p>}</div>}
    {!contactMode && <label className="additional-requirements">Additional notes<textarea name="requirements" rows={3} placeholder="Anything else we should know" /></label>}
    <button className="button" type="submit">{contactMode ? 'Send enquiry' : 'Send enquiry'} <ArrowRight size={15} /></button>
  </form>
}

function SectionHeading({ title, href, action = 'View all' }: { title: string; href?: string; action?: string }) {
  return (
    <div className="section-heading">
      <h2>{title}</h2>
      {href && <Link className="text-link" href={href}>{action} <ArrowRight size={14} /></Link>}
    </div>
  )
}

function Home() {
  const categories = [
    { title: 'Galaxy S Series', image: media.products.s24Ultra, alt: 'Samsung Galaxy S24 Ultra', filter: 'S' },
    { title: 'Galaxy A Series', image: media.products.a54, alt: 'Samsung Galaxy A54 5G', filter: 'A' },
    { title: 'Galaxy Z Series', image: media.products.zFlip5, alt: 'Samsung Galaxy Z Flip5', filter: 'Z' },
    { title: 'Galaxy FE Series', image: media.products.s24FE, alt: 'Samsung Galaxy S24 FE', filter: 'FE' },
  ]
  const faq = [
    ['Do you supply Samsung phones in bulk?', 'Yes. Boadel handles pre-owned Samsung wholesale for businesses. Current models and quantities are in the stock catalogue.'],
    ['Can I request multiple models in one quotation?', 'Yes. Include several models and quantities in a single request and we confirm batch details and pricing together.'],
    ['How are device conditions graded?', 'Listings carry a condition grade. The specific definitions and batch-level details are confirmed in the quotation.'],
    ['How is availability confirmed?', 'Catalogue quantities are indicative. Availability is reconfirmed as part of a quotation before any order is agreed.'],
    ['Can international buyers enquire?', 'Yes. Destination, fulfilment options and applicable terms are confirmed per request.'],
    ['How do wholesale quotations work?', 'Share your requirements. A quotation confirms availability and pricing. No payment is taken by submitting an enquiry.'],
  ]
  return (
    <>
      <section className="hero wrap">
        <div className="hero-copy">
          <h1>Pre-owned Samsung,<br /><em>supplied in bulk.</em></h1>
          <p className="hero-lede">Wholesale stock for businesses. Explore available models and request pricing.</p>
          <div className="hero-actions">
            <Link href="/request-quote" className="button">Request a quote <ArrowRight size={15} /></Link>
            <Link href="/wholesale-stock" className="button button-quiet">Browse stock <ArrowDownRight size={15} /></Link>
          </div>
        </div>
        <div className="hero-image">
          <Photo src={media.products.s24Ultra} alt="Samsung Galaxy S24 Ultra" priority sizes="(max-width: 800px) 100vw, 55vw" />
          <div className="hero-image-inset">
            <Photo src={media.products.s23} alt="Samsung Galaxy S23" sizes="150px" />
          </div>
        </div>
      </section>

      <section className="category-section wrap reveal">
        <SectionHeading title="Browse by series" href="/wholesale-stock" action="All stock" />
        <div className="category-grid">
          {categories.map((cat, i) => (
            <Link key={cat.title} href={`/wholesale-stock?series=${cat.filter}`} className="category-card reveal" style={{ ['--i' as string]: i }}>
              <div className="category-photo"><Photo src={cat.image} alt={cat.alt} sizes="(max-width: 760px) 85vw, 24vw" /></div>
              <span>{cat.title} <ArrowRight size={13} /></span>
            </Link>
          ))}
        </div>
      </section>

      <section className="section wrap reveal">
        <SectionHeading title="Current stock" href="/wholesale-stock" action="View all" />
        <ProductList compact />
      </section>

      <section className="process-section reveal">
        <div className="wrap process-grid">
          <div className="process-heading reveal">
            <h2>From browse<br />to fulfilment.</h2>
            <div className="process-photo">
              <Photo src={media.editorial.workspace} alt="Workspace" sizes="(max-width: 760px) 90vw, 35vw" />
            </div>
          </div>
          <div className="steps">
            {[
              ['01', 'Browse stock', 'Review models, grades, storage and quantities.'],
              ['02', 'Submit requirements', 'Single model or a mixed batch — your choice.'],
              ['03', 'Receive a quotation', 'Confirmed availability, pricing and details.'],
              ['04', 'Agree the order', 'Review and confirm before anything is committed.'],
              ['05', 'Arrange fulfilment', 'Delivery confirmed for the agreed stock.'],
            ].map(([n, title, text]) => (
              <div className="step reveal" key={n}>
                <span>{n}</span>
                <div><h3>{title}</h3><p>{text}</p></div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="faq-section reveal">
        <div className="wrap faq-layout">
          <h2>Common questions</h2>
          <div className="faq-list">
            {faq.map(([q, a]) => (
              <details key={q}><summary>{q}<ChevronDown size={15} /></summary><p>{a}</p></details>
            ))}
          </div>
        </div>
      </section>

      <section className="closing-section reveal">
        <div className="wrap closing-inner">
          <h2>Source your next batch with Boadel.</h2>
          <Link href="/request-quote" className="button button-light">Request a quotation <ArrowRight size={15} /></Link>
        </div>
      </section>
    </>
  )
}

function AboutPage() {
  return (
    <main className="inner-page wrap about-page">
      <div className="page-intro">
        <h1>A focused source for<br />Samsung wholesale.</h1>
        <p>Boadel is built around pre-owned Samsung smartphones and the businesses that source them in bulk.</p>
      </div>
      <section className="about-split">
        <div className="about-photo about-photo-tall"><Photo src={media.products.s24Ultra} alt="Samsung Galaxy S24 Ultra" sizes="(max-width: 760px) 90vw, 48vw" /></div>
        <div className="about-copy">
          <h2>One category, built around trade needs.</h2>
          <p>We focus on pre-owned Samsung smartphone wholesale. The catalogue is organised by model, storage, condition grade and available quantity — buyers can ask about one model or mix devices in a single request.</p>
        </div>
      </section>
      <section className="about-split about-split-reverse">
        <div className="about-photo"><Photo src={media.editorial.inspection} alt="Device inspection" sizes="(max-width: 760px) 90vw, 48vw" /></div>
        <div className="about-copy" id="inspection">
          <h2>Condition made clear.</h2>
          <p>Stock carries a condition grade. The precise definitions and batch notes are confirmed for the stock being quoted — not assumed from a universal label.</p>
          <div className="about-grade-row">
            <span><b>A</b><strong>Grade A</strong></span>
            <span><b>B</b><strong>Grade B</strong></span>
          </div>
        </div>
      </section>
      <section className="about-split">
        <div className="about-photo"><Photo src={media.editorial.stock} alt="Device stock review" sizes="(max-width: 760px) 90vw, 48vw" /></div>
        <div className="about-copy">
          <h2>A stock list is the start of a conversation.</h2>
          <p>Models and quantities are a starting point. Sourcing details and current batch availability are confirmed through the buying conversation. The catalogue covers Galaxy S, A and Z models.</p>
        </div>
      </section>
      <section className="about-process">
        <div>
          <h2>Enquiry to fulfilment.</h2>
          <Link className="text-link" href="/wholesale-stock">Explore current stock <ArrowRight size={14} /></Link>
        </div>
        <ol>
          <li><b>01</b><span><strong>Browse</strong><small>Review the catalogue and identify the stock you need.</small></span></li>
          <li><b>02</b><span><strong>Enquire</strong><small>Send a single or multi-model request.</small></span></li>
          <li><b>03</b><span><strong>Confirm</strong><small>Review the quotation and agree order details.</small></span></li>
          <li><b>04</b><span><strong>Fulfil</strong><small>Confirm delivery with the operator.</small></span></li>
        </ol>
      </section>
      <section className="about-cta">
        <h2>Tell us what your business needs.</h2>
        <Link className="button" href="/request-quote">Request a quotation <ArrowRight size={14} /></Link>
      </section>
    </main>
  )
}

function ContactPage() {
  return (
    <main className="inner-page wrap contact-page">
      <div className="contact-layout">
        <section className="contact-intro">
          <h1>Let&apos;s talk business.</h1>
          <div className="contact-image">
            <Photo src={media.contactSamsung} alt="Samsung Galaxy A54 5G" priority sizes="(max-width: 760px) 90vw, 42vw" />
          </div>
          <div className="contact-channels">
            <div><span>Stock enquiries</span><p>Models, quantities and availability.</p></div>
            <div><span>Account enquiries</span><p>Trade accounts and ongoing sourcing.</p></div>
            <div><span>General</span><p>Anything else — use the form.</p></div>
          </div>
        </section>
        <section className="contact-form-panel">
          <h2>Send an enquiry</h2>
          <QuoteForm contactMode />
        </section>
      </div>
    </main>
  )
}

function QuotePage({ initialModels, initialQuantities }: { initialModels: string[]; initialQuantities: number[] }) {
  return (
    <main className="inner-page wrap quote-page">
      <div className="page-intro">
        <h1>Request a wholesale quote.</h1>
        <p>Share your requirements across one or more models and we&apos;ll confirm availability and pricing.</p>
      </div>
      <div className="quote-layout">
        <section><QuoteForm initialModels={initialModels} initialQuantities={initialQuantities} /></section>
        <aside className="form-aside">
          <strong>What happens next</strong>
          <ol>
            <li><b>01</b><span>We review the models and quantities in your request.</span></li>
            <li><b>02</b><span>Availability, condition and pricing are confirmed for the batch.</span></li>
            <li><b>03</b><span>You receive a quotation to review before deciding.</span></li>
            <li><b>04</b><span>If you proceed, fulfilment and delivery are confirmed.</span></li>
          </ol>
        </aside>
      </div>
    </main>
  )
}

function ArticleCard({ article }: { article: typeof articles[number] }) {
  return (
    <Link href={`/blog/${article.slug}`} className="article-card">
      <div className="article-image"><Photo src={article.image} alt={article.alt} sizes="(max-width: 760px) 90vw, 30vw" /></div>
      <span>{article.category}</span>
      <h3>{article.title}</h3>
      <small>{article.date} · {article.read}</small>
    </Link>
  )
}

function BlogPage() {
  const [query, setQuery] = useState('')
  const [topic, setTopic] = useState('All topics')
  const [currentPage, setCurrentPage] = useState(1)
  const topics = ['All topics', ...Array.from(new Set(articles.map(article => article.category)))]
  const filtered = articles.filter(article => (topic === 'All topics' || article.category === topic) && `${article.title} ${article.category} ${article.excerpt}`.toLowerCase().includes(query.toLowerCase()))
  const pageSize = 6
  const visible = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize)
  const maxPage = Math.max(1, Math.ceil(filtered.length / pageSize))
  const featured = articles[0]
  return (
    <main className="inner-page wrap blog-page">
      <div className="page-intro">
        <h1>Notes for the trade.</h1>
      </div>
      <Link className="featured-article" href={`/blog/${featured.slug}`}>
        <div className="featured-article-photo"><Photo src={featured.image} alt={featured.alt} sizes="(max-width: 760px) 100vw, 55vw" /></div>
        <div>
          <span>{featured.category}</span>
          <h2>{featured.title}</h2>
          <span className="text-link">Read <ArrowRight size={14} /></span>
        </div>
      </Link>
      <section className="blog-listing">
        <div className="blog-tools">
          <label className="search-field"><Search size={15} /><input aria-label="Search" placeholder="Search" value={query} onChange={e => { setQuery(e.target.value); setCurrentPage(1) }} /></label>
          <div className="blog-topics" aria-label="Filter by topic">
            {topics.map(item => <button key={item} onClick={() => { setTopic(item); setCurrentPage(1) }} className={topic === item ? 'filter-chip active' : 'filter-chip'}>{item}</button>)}
          </div>
        </div>
        <div className="article-grid blog-grid">{visible.map(article => <ArticleCard key={article.slug} article={article} />)}</div>
        {visible.length === 0 && <div className="empty-results"><strong>No articles match.</strong><button onClick={() => { setQuery(''); setTopic('All topics') }}>Clear</button></div>}
        <nav className="pagination" aria-label="Pages">
          <button disabled={currentPage <= 1} onClick={() => setCurrentPage(p => p - 1)}><ArrowLeft size={14} /> Previous</button>
          <span>{currentPage} / {maxPage}</span>
          <button disabled={currentPage >= maxPage} onClick={() => setCurrentPage(p => p + 1)}>Next <ArrowRight size={14} /></button>
        </nav>
      </section>
    </main>
  )
}

function ArticlePage({ slug }: { slug: string }) {
  const article = articles.find(item => item.slug === slug) ?? articles[0]
  const related = articles.filter(item => item.slug !== article.slug && item.category === article.category).slice(0, 2)
  const suggested = related.length ? related : articles.filter(item => item.slug !== article.slug).slice(0, 2)
  return (
    <main className="inner-page wrap article-page">
      <div className="article-body">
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
            {article.sections.map((section, index) => (
              <a key={section.heading} href={`#section-${index + 1}`}>{section.heading}</a>
            ))}
          </nav>
          <div className="article-content">
            {article.sections.map((section, index) => (
              <section key={section.heading} id={`section-${index + 1}`}>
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
      </div>
      <section className="related-articles">
        <SectionHeading title="Keep reading" href="/blog" action="All insights" />
        <div className="article-grid">{suggested.map(item => <ArticleCard key={item.slug} article={item} />)}</div>
      </section>
      <section className="article-cta">
        <h2>Have a batch in mind?</h2>
        <Link className="button" href="/request-quote">Request a quotation <ArrowRight size={14} /></Link>
      </section>
    </main>
  )
}

function Footer() {
  return (
    <footer className="site-footer">
      <div className="footer-inner wrap">
        <div className="footer-brand">
          <Link href="/" aria-label="Boadel home">
            <Image src="/logo.png" alt="Boadel" width={96} height={30} unoptimized style={{ objectFit: 'contain', display: 'block' }} />
          </Link>
          <p>Pre-owned Samsung,<br />wholesale for the trade.</p>
        </div>
        <nav className="footer-links" aria-label="Footer navigation">
          <div>
            <strong>Catalogue</strong>
            <Link href="/wholesale-stock">Stock</Link>
            <Link href="/request-quote">Request a quote</Link>
          </div>
          <div>
            <strong>Company</strong>
            <Link href="/about">About</Link>
            <Link href="/contact">Contact</Link>
          </div>
          <div>
            <strong>Resources</strong>
            <Link href="/blog">Insights</Link>
            <Link href="/admin">Admin</Link>
          </div>
        </nav>
      </div>
      <div className="footer-bottom wrap">
        <span>© 2026 Boadel</span>
      </div>
    </footer>
  )
}

export default function PublicSite({ page, initialModels = [], initialQuantities = [], articleSlug = '', initialSeries = '' }: { page: string; initialModels?: string[]; initialQuantities?: number[]; articleSlug?: string; initialSeries?: string }) {
  const seriesFilter = ({ S: 'S Series', A: 'A Series', Z: 'Z Series', FE: 'FE Series' } as Record<string, string>)[initialSeries] ?? initialSeries

  useEffect(() => {
    if (!('IntersectionObserver' in window)) return
    const targets = document.querySelectorAll<HTMLElement>('.reveal')
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return
        entry.target.classList.add('revealed')
        observer.unobserve(entry.target)
      })
    }, { threshold: 0.08, rootMargin: '0px 0px -48px 0px' })
    targets.forEach(t => observer.observe(t))
    return () => observer.disconnect()
  }, [page])

  const stockPage = (
    <main className="inner-page wrap inventory-page">
      <div className="page-intro">
        <h1>Samsung stock,<br />ready to source.</h1>
        <p>Browse models and build a multi-model pricing request.</p>
      </div>
      <ProductList initialSeries={seriesFilter || 'All series'} />
    </main>
  )

  return (
    <div className="public-shell">
      <Header />
      {page === 'home' ? <Home /> : page === 'about' ? <AboutPage /> : page === 'contact' ? <ContactPage /> : page === 'request-quote' ? <QuotePage initialModels={initialModels} initialQuantities={initialQuantities} /> : page === 'wholesale-stock' ? stockPage : page === 'blog' ? <BlogPage /> : <ArticlePage slug={articleSlug} />}
      <Footer />
    </div>
  )
}
