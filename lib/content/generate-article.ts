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
      error?: { message?: string }
    }
    if (data.error) console.warn('[generateArticle] Gemini error:', data.error.message)
    const parts = data.candidates?.[0]?.content?.parts ?? []; const textPart = parts.find((p: {text?: string}) => typeof p.text === 'string' && p.text.length > 0); return textPart?.text ?? ''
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

  // 4. Build article generation prompt
  const prompt = `You are a senior content writer for Boadel Mobile, a B2B wholesale Samsung smartphone supplier in Nigeria.

ARTICLE TOPIC: ${idea.title}
PRIMARY KEYWORD: ${idea.primaryKeyword}
SECONDARY KEYWORDS: ${(idea.secondaryKeywords ?? []).join(', ')}
TARGET AUDIENCE: ${idea.targetAudience}
SEARCH INTENT: ${idea.searchIntent}

ARTICLE OUTLINE TO FOLLOW:
${JSON.stringify(idea.articleOutline ?? [], null, 2)}

AEO QUESTIONS TO ANSWER:
${(idea.aeoQuestions ?? []).join('\n')}

LIVE INVENTORY CONTEXT (use this data, do NOT fabricate prices or stock counts):
${inventoryContext || '(No inventory data available — use general language only)'}

SOURCE MATERIAL:
${sourceContent || '(No source material available)'}

Write a complete blog article following the outline above. Requirements:
- Minimum 450 words
- Include at least one internal link using format [link text](/wholesale-stock) or [link text](/request-quote)
- Use the primary keyword naturally 2-3 times
- Write a compelling meta title (50-60 chars) and meta description (130-155 chars)
- Include 3 FAQs at the end
- Write for wholesale buyers making bulk purchasing decisions
- IMPORTANT: Only mention specific prices or stock counts if they appear in the LIVE INVENTORY CONTEXT above. Otherwise, use general language like "competitively priced" or "available in bulk".

Return JSON with this exact shape:
{
  "title": "Article title",
  "excerpt": "2-3 sentence summary for blog listing",
  "metaTitle": "SEO meta title",
  "metaDescription": "SEO meta description",
  "estimatedReadTimeMin": 5,
  "body": [
    { "_type": "block", "style": "h2", "children": [{ "_type": "span", "text": "Section heading" }] },
    { "_type": "block", "style": "normal", "children": [{ "_type": "span", "text": "Paragraph text. <a href='/wholesale-stock'>View our stock</a>" }] }
  ],
  "faqs": [
    { "question": "Q1?", "answer": "A1." }
  ]
}

Return ONLY the JSON object, no other text.`

  // 5. Call OpenAI
  const rawContent = await callOpenAI(prompt, 3000)
  if (!rawContent) {
    throw new Error('[generateArticle] Empty response from OpenAI.')
  }

  // 6. Parse response — strip non-ASCII chars Gemini sometimes emits
  function cleanJson(raw: string): string {
    return raw
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .replace(/[^\x20-\x7E\n\r\t]/g, ' ')
      .trim()
  }

  let parsed: ArticleResponse
  try {
    parsed = JSON.parse(cleanJson(rawContent)) as ArticleResponse
  } catch (err) {
    const cleaned = cleanJson(rawContent)
    const lastBrace = cleaned.lastIndexOf('}')
    if (lastBrace > 0) {
      try {
        parsed = JSON.parse(cleaned.slice(0, lastBrace + 1)) as ArticleResponse
      } catch {
        throw new Error(`[generateArticle] Failed to parse AI response as JSON: ${String(err)}. Raw: ${rawContent.slice(0, 200)}`)
      }
    } else {
      throw new Error(`[generateArticle] Failed to parse AI response as JSON: ${String(err)}`)
    }
  }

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
