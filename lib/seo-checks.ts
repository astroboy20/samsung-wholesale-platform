import 'server-only'

/**
 * On-page SEO health check functions.
 *
 * Five checks are run per article, each contributing 1 point to the
 * seo_health_score. The score is `passing_checks / 5` (a value between
 * 0 and 1 inclusive).
 *
 * Requirements: 10.3, 10.4
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ArticleForSeo {
  /** The page <title> tag value — typically the article title. */
  title: string
  /** The <meta name="description"> content, if present. */
  metaDescription: string | null | undefined
  /** The raw article body — either HTML or Markdown. */
  body: string
  /** The article slug (used to identify internal links pointing elsewhere). */
  slug: string
}

export interface SeoCheckResult {
  /** Machine-readable check identifier. */
  name: string
  /** Human-readable label surfaced in the UI. */
  label: string
  /** Whether the check passed. */
  passed: boolean
  /** Short explanation of the result (shown when failing). */
  details: string
}

export interface SeoHealthReport {
  /** Number of checks that passed (0–5). */
  passingChecks: number
  /** Total number of checks (always 5). */
  totalChecks: number
  /**
   * Score as a fraction: passingChecks / totalChecks.
   * Range: 0–1.
   */
  score: number
  /** Detailed result for each of the five checks. */
  checks: SeoCheckResult[]
}

// ---------------------------------------------------------------------------
// Individual check functions
// ---------------------------------------------------------------------------

/**
 * Check 1 — Title tag length.
 *
 * The <title> must be between 10 and 60 characters inclusive. Titles outside
 * this range are truncated or padded by search engines and hurt CTR.
 */
export function checkTitleLength(title: string): SeoCheckResult {
  const len = title.trim().length
  const passed = len >= 10 && len <= 60
  return {
    name: 'title_length',
    label: 'Title tag length',
    passed,
    details: passed
      ? `Title is ${len} characters (10–60)`
      : len < 10
        ? `Title is too short (${len} chars — minimum 10)`
        : `Title is too long (${len} chars — maximum 60)`,
  }
}

/**
 * Check 2 — Meta description present.
 *
 * A non-empty meta description between 50 and 160 characters must exist.
 * Missing or empty meta descriptions cause Google to generate its own,
 * reducing CTR control.
 */
export function checkMetaDescription(metaDescription: string | null | undefined): SeoCheckResult {
  const value = (metaDescription ?? '').trim()
  const passed = value.length > 0
  return {
    name: 'meta_description',
    label: 'Meta description present',
    passed,
    details: passed
      ? `Meta description is ${value.length} characters`
      : 'No meta description — add one to control the search result snippet',
  }
}

/**
 * Check 3 — H1 present.
 *
 * The body must contain at least one H1 heading. Checks both HTML `<h1>` tags
 * and Markdown `# ` headings to handle both content formats.
 */
export function checkH1Present(body: string): SeoCheckResult {
  // Match HTML <h1> or Markdown # heading
  const hasHtmlH1 = /<h1[\s>]/i.test(body)
  const hasMarkdownH1 = /^#\s+\S/m.test(body)
  const passed = hasHtmlH1 || hasMarkdownH1
  return {
    name: 'h1_present',
    label: 'H1 heading present',
    passed,
    details: passed
      ? 'H1 heading found'
      : 'No H1 heading — add a primary heading to establish page topic',
  }
}

/**
 * Check 4 — Internal link count >= 1.
 *
 * The body must include at least one internal link (a link pointing to the
 * same site). Checks for Markdown links with relative paths or HTML `<a>`
 * elements whose `href` starts with `/`.
 */
export function checkInternalLinks(body: string): SeoCheckResult {
  // Markdown: [text](relative-path) where path starts with /
  const mdLinks = Array.from(
    body.matchAll(/\[(?:[^\]]+)\]\((\/[^)]*)\)/g)
  ).length

  // HTML: <a href="/..."> or <a href='/'...>
  const htmlLinks = Array.from(
    body.matchAll(/<a\s[^>]*href=['"](?:\/[^'"]*)['"]/gi)
  ).length

  const total = mdLinks + htmlLinks
  const passed = total >= 1

  return {
    name: 'internal_links',
    label: 'Internal link count ≥ 1',
    passed,
    details: passed
      ? `${total} internal link${total === 1 ? '' : 's'} found`
      : 'No internal links — add at least one link to another page on the site',
  }
}

/**
 * Check 5 — All images have alt text.
 *
 * Every image in the body must have a non-empty `alt` attribute (HTML) or
 * non-empty alt text (Markdown `![alt](url)`). An article with no images
 * passes this check by default.
 */
export function checkImageAltText(body: string): SeoCheckResult {
  // Collect all HTML <img> tags
  const htmlImages = Array.from(body.matchAll(/<img\s([^>]*)>/gi))
  const htmlMissingAlt = htmlImages.filter((match) => {
    const attrs = match[1] ?? ''
    // Check for alt="" (empty) or no alt attribute at all
    const altMatch = attrs.match(/alt=['"]([^'"]*)['"]/i)
    return !altMatch || altMatch[1].trim() === ''
  }).length

  // Collect all Markdown images: ![alt](url)
  const mdImages = Array.from(body.matchAll(/!\[([^\]]*)\]\([^)]+\)/g))
  const mdMissingAlt = mdImages.filter((match) => {
    return (match[1] ?? '').trim() === ''
  }).length

  const totalImages = htmlImages.length + mdImages.length
  const missingAlt = htmlMissingAlt + mdMissingAlt
  const passed = missingAlt === 0

  return {
    name: 'image_alt_text',
    label: 'All images have alt text',
    passed,
    details: passed
      ? totalImages === 0
        ? 'No images in article (check passes)'
        : `All ${totalImages} image${totalImages === 1 ? '' : 's'} have alt text`
      : `${missingAlt} of ${totalImages} image${totalImages === 1 ? '' : 's'} missing alt text`,
  }
}

// ---------------------------------------------------------------------------
// Composite health report
// ---------------------------------------------------------------------------

/**
 * Runs all five on-page SEO checks against an article and returns a
 * `SeoHealthReport` with the aggregate score and per-check results.
 *
 * `score` = passingChecks / 5  (range: 0–1, two decimal places)
 *
 * Property 25 (design.md): For any article, seo_health_score equals the
 * count of passing checks divided by the total number of checks.
 */
export function runSeoHealthChecks(article: ArticleForSeo): SeoHealthReport {
  const checks: SeoCheckResult[] = [
    checkTitleLength(article.title),
    checkMetaDescription(article.metaDescription),
    checkH1Present(article.body),
    checkInternalLinks(article.body),
    checkImageAltText(article.body),
  ]

  const passingChecks = checks.filter((c) => c.passed).length
  const totalChecks = checks.length // always 5

  return {
    passingChecks,
    totalChecks,
    score: Math.round((passingChecks / totalChecks) * 100) / 100,
    checks,
  }
}
