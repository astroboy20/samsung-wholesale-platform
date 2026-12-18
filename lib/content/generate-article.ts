import 'server-only'

import { sanityClient } from '@/lib/sanity/client'
import { readMultipleDocuments } from '@/lib/google/docs'
import { createServerClient } from '@/lib/supabase/server'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface ArticleOutlineItem {
  style: string
  text: string
}

interface ContentIdeaBrief {
  _id: string
  title: string
  summary: string
  searchIntent: string
  primaryKeyword: string
  secondaryKeywords: string[]
  aeoQuestions: string[]
  articleOutline: ArticleOutlineItem[]
  sourceDocumentIds: string[]
  targetAudience: string
}

interface SanityBlock {
  _type: string
  style?: string
  children?: Array<{ _type: string; text?: string }>
}

interface FaqItem {
  question: string
  answer: string
}

interface ArticleResponse {
  title: string
  excerpt: string
  metaTitle: string
  metaDescription: string
  estimatedReadTimeMin: number
  body: SanityBlock[]
  faqs: FaqItem[]
}

interface DeviceRow {
  model: string
  series: string
  grade: string
  quantity_available: number
  price_ngn: number
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Generates a URL-safe slug from a title string.
 * Max 80 characters, lowercased, spaces → hyphens, non-alphanumeric removed.
 */
function generateSlug(title: string): string {
  return title
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .slice(0, 80)
}

/**
 * Extracts potential Samsung model names (e.g. S21, S22, S23, S24, S25, Galaxy)
 * from a combined text string.
 */
function extractModelNames(text: string): string[] {
  const models: string[] = []
  const galaxyMatch = /galaxy/i.test(text)
  if (galaxyMatch) models.push('Galaxy')

  const sSeriesMatches = text.match(/S\d{2}(?:\s|$|FE|Ultra|Plus|\+)/gi)
  if (sSeriesMatches) {
    for (const m of sSeriesMatches) {
      const cleaned = m.trim().replace(/\s+.*$/, '')
      if (!models.includes(cleaned)) models.push(cleaned)
    }
  }

  return models
}

async function callOpenAI(prompt: string, maxTokens = 2000): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY ?? process.env.OPENAI_API_KEY
  if (!apiKey) {
    console.warn('[generateArticle] No AI API key set; skipping AI call.')
    return ''
  }
  if (process.env.GEMINI_API_KEY) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`
    // Retry up to 3 times with exponential backoff for rate limit errors
    for (let attempt = 1; attempt <= 3; attempt++) {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { maxOutputTokens: Math.min(maxTokens * 2, 8192), temperature: 0.7 },
        }),
      })
      const data = (await response.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
        error?: { message?: string; code?: number }
      }
      if (data.error) {
        const isRateLimit = data.error.code === 429 || /quota|rate/i.test(data.error.message ?? '')
        console.warn(`[generateArticle] Gemini error (attempt ${attempt}):`, data.error.message)
        if (isRateLimit && attempt < 3) {
          await new Promise(r => setTimeout(r, attempt * 5000))
          continue
        }
        return ''
      }
      const parts = data.candidates?.[0]?.content?.parts ?? []
      const textPart = parts.find((p: {text?: string}) => typeof p.text === 'string' && p.text.length > 0)
      return textPart?.text ?? ''
    }
    return ''
  }
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'gpt-4o-mini', messages: [{ role: 'user', content: prompt }], temperature: 0.7, max_tokens: maxTokens }),
  })
  const data = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> }
  return data.choices?.[0]?.message?.content ?? ''
}

// ---------------------------------------------------------------------------
// Exported function
// ---------------------------------------------------------------------------

/**
 * Generates a full blog article for a `contentIdea` document, creates the
 * `blogPost` document in Sanity, and returns the new post's `_id`.
 *
 * Throws if the contentIdea is not found or AI returns an unusable response.
 */
export async function generateArticle(ideaId: string): Promise<string> {
  // 1. Fetch the contentIdea brief from Sanity
  const idea = await sanityClient.fetch<ContentIdeaBrief | null>(
    `*[_type == "contentIdea" && _id == $ideaId][0] {
      _id,
      title,
      summary,
      searchIntent,
      primaryKeyword,
      secondaryKeywords,
      aeoQuestions,
      articleOutline,
      sourceDocumentIds,
      targetAudience
    }`,
    { ideaId }
  )

  if (!idea) {
    throw new Error(`ContentIdea not found: ${ideaId}`)
  }

  // 2. Load source documents
  let sourceContent = ''
  if ((idea.sourceDocumentIds ?? []).length > 0) {
    try {
      const docs = await readMultipleDocuments(idea.sourceDocumentIds)
      sourceContent = docs
        .map((d) => d.content)
        .join('\n\n')
        .slice(0, 3000)
    } catch (err) {
      console.warn(
        '[generateArticle] Failed to load source documents; continuing without them.',
        err
      )
    }
  }

  // 3. Query Supabase for inventory of devices mentioned in the topic
  let inventoryContext = ''
  try {
    const supabase = createServerClient()
    const searchText = `${idea.title} ${idea.primaryKeyword}`
    const modelNames = extractModelNames(searchText)

    let query = supabase
      .from('devices')
      .select('model, series, grade, quantity_available, price_ngn')
      .in('status', ['Active', 'Low Stock'])

    if (modelNames.length > 0) {
      // Build ILIKE conditions dynamically — supabase-js uses .or() with filter strings
      const ilikeFilters = modelNames
        .map((m) => `model.ilike.%${m}%`)
        .join(',')
      query = query.or(ilikeFilters)
    } else {
      // Fall back to top 5 by quantity
      query = query.order('quantity_available', { ascending: false }).limit(5)
    }

    const { data: devices, error } = await query
    if (error) throw error

    if (devices && devices.length > 0) {
      inventoryContext = (devices as DeviceRow[])
        .map(
          (d) =>
            `${d.model} ${d.series} Grade ${d.grade} qty:${d.quantity_available} price:₦${d.price_ngn}`
        )
        .join('\n')
    }
  } catch (err) {
    console.warn(
      '[generateArticle] Failed to load inventory from Supabase; continuing without it.',
      err
    )
  }

  // 4a. Generate metadata + FAQs (small, reliable response)
  const metaPrompt = `You are a content writer for Boadel Mobile, a B2B wholesale Samsung supplier in Nigeria.

TOPIC: ${idea.title}
PRIMARY KEYWORD: ${idea.primaryKeyword}
TARGET AUDIENCE: ${idea.targetAudience}
SEARCH INTENT: ${idea.searchIntent}

Return ONLY this JSON object, no markdown, no code fences:
{
  "title": "Article title (keep under 70 chars)",
  "excerpt": "One sentence summary for blog listing",
  "metaTitle": "SEO meta title (50-60 chars)",
  "metaDescription": "SEO meta description (130-155 chars)",
  "estimatedReadTimeMin": 5,
  "faqs": [
    { "question": "Q1?", "answer": "A1 in 1-2 sentences." },
    { "question": "Q2?", "answer": "A2 in 1-2 sentences." },
    { "question": "Q3?", "answer": "A3 in 1-2 sentences." }
  ]
}`

  // 4b. Generate body separately (larger response)
  const bodyPrompt = `You are a content writer for Boadel Mobile, a B2B wholesale Samsung supplier in Nigeria.

Write a blog article body for this topic: ${idea.title}
PRIMARY KEYWORD: ${idea.primaryKeyword} (use 2-3 times naturally)
TARGET AUDIENCE: ${idea.targetAudience}
LIVE INVENTORY: ${inventoryContext || '(use general language, no specific prices)'}

Requirements:
- 5-6 paragraphs minimum
- Include H2 headings for each section
- Include ONE internal link: [View wholesale stock](/wholesale-stock)
- Do NOT fabricate prices unless they appear in LIVE INVENTORY above

Return ONLY a JSON array of Portable Text blocks, no markdown, no code fences:
[
  { "_type": "block", "style": "h2", "children": [{ "_type": "span", "text": "Section heading" }] },
  { "_type": "block", "style": "normal", "children": [{ "_type": "span", "text": "Paragraph text here." }] }
]`

  // 5. Call AI sequentially to avoid rate limits on free Gemini tier
  const rawMeta = await callOpenAI(metaPrompt, 1000)
  if (!rawMeta) throw new Error('[generateArticle] Empty meta response from AI.')

  // Small delay to avoid rate limiting
  await new Promise(resolve => setTimeout(resolve, 2000))

  const rawBody = await callOpenAI(bodyPrompt, 4000)
  if (!rawBody) throw new Error('[generateArticle] Empty body response from AI.')

  // 6. Parse response — strip non-ASCII chars Gemini sometimes emits
  const rawContent = `${rawMeta}|||BODY|||${rawBody}` // unused, kept for type compat

  // 6. Parse meta response
  function cleanJson(raw: string): string {
    return raw
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .replace(/[^\x20-\x7E\n\r\t]/g, ' ')
      .trim()
  }

  function tryParseJson<T>(raw: string, label: string): T {
    const cleaned = cleanJson(raw)
    try {
      return JSON.parse(cleaned) as T
    } catch (err) {
      // Try recovering at last complete boundary
      const lastBrace = cleaned.lastIndexOf('}')
      const lastBracket = cleaned.lastIndexOf(']')
      const boundary = Math.max(lastBrace, lastBracket)
      if (boundary > 0) {
        const closing = cleaned[boundary] === '}' ? '}' : ']'
        try {
          return JSON.parse(cleaned.slice(0, boundary + 1) + (closing === '}' ? '' : '')) as T
        } catch { /* fall through */ }
      }
      throw new Error(`${label}: ${String(err)}. Raw: ${raw.slice(0, 200)}`)
    }
  }

  interface MetaResponse {
    title: string
    excerpt: string
    metaTitle: string
    metaDescription: string
    estimatedReadTimeMin: number
    faqs: Array<{ question: string; answer: string; _key?: string }>
  }

  const meta = tryParseJson<MetaResponse>(rawMeta, '[generateArticle] Failed to parse meta')
  const bodyBlocks = tryParseJson<ArticleResponse['body']>(rawBody, '[generateArticle] Failed to parse body')

  // Merge into the shape the rest of the code expects
  const parsed: ArticleResponse = {
    title: meta.title,
    excerpt: meta.excerpt,
    metaTitle: meta.metaTitle,
    metaDescription: meta.metaDescription,
    estimatedReadTimeMin: meta.estimatedReadTimeMin ?? 5,
    body: Array.isArray(bodyBlocks) ? bodyBlocks : [],
    faqs: meta.faqs ?? [],
  }

  void rawContent // suppress unused warning

  // 7. Create the blogPost document in Sanity
  const nanoid = () => Math.random().toString(36).slice(2, 10)

  // Ensure every body block and its children have a _key
  const bodyWithKeys = (parsed.body ?? []).map((block) => ({
    ...block,
    _key: (block as { _key?: string })._key ?? nanoid(),
    children: ((block as { children?: Array<Record<string, unknown>> }).children ?? []).map((child) => ({
      ...child,
      _key: (child as { _key?: string })._key ?? nanoid(),
    })),
  }))

  // Ensure every FAQ has a _key
  const faqsWithKeys = (parsed.faqs ?? []).map((faq) => ({
    ...faq,
    _key: (faq as { _key?: string })._key ?? nanoid(),
  }))

  const post = await sanityClient.create({
    _type: 'blogPost',
    title: parsed.title,
    slug: { _type: 'slug', current: generateSlug(parsed.title) },
    excerpt: parsed.excerpt,
    body: bodyWithKeys,
    category: 'Wholesale Guide',
    primaryKeyword: idea.primaryKeyword,
    secondaryKeywords: idea.secondaryKeywords ?? [],
    metaTitle: parsed.metaTitle,
    metaDescription: parsed.metaDescription,
    faqs: faqsWithKeys,
    sourceReferences: (idea.sourceDocumentIds ?? []).map((id: string) => ({
      _key: nanoid(),
      docId: id,
      url: null,
    })),
    editorialStatus: 'draft',
    publishedAt: new Date().toISOString(),
    lastFactCheckedAt: new Date().toISOString(),
  })

  // 8. Patch the contentIdea to reflect the draft was created
  await sanityClient
    .patch(ideaId)
    .set({ status: 'draftCreated' })
    .commit()

  return post._id
}
