import 'server-only'

import { sanityClient } from '@/lib/sanity/client'
import { readMultipleDocuments } from '@/lib/google/docs'
import { createServerClient } from '@/lib/supabase/server'
import { callAI } from '@/lib/content/ai'
import { media } from '@/lib/media'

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
 * Picks the best image URL from the media library based on keywords in the
 * article title, uploads it to Sanity as an image asset, and returns the
 * asset reference object ready for use as `mainImage`.
 * Returns null if the upload fails — the article is still created without an image.
 */
async function uploadMainImage(
  title: string,
  alt: string
): Promise<{ _type: 'image'; asset: { _type: 'reference'; _ref: string }; alt: string } | null> {
  const t = title.toLowerCase()

  // Pick the most specific product image based on title keywords
  const imageUrl =
    /s25\s*ultra/i.test(t)  ? media.products.s25Ultra  :
    /s24\s*ultra/i.test(t)  ? media.products.s24Ultra  :
    /s24\s*fe/i.test(t)     ? media.products.s24FE     :
    /s24\s*plus|s24\+/i.test(t) ? media.products.s24Plus :
    /s24/i.test(t)          ? media.products.s24       :
    /s23\s*ultra/i.test(t)  ? media.products.s23Ultra  :
    /s23\s*fe/i.test(t)     ? media.products.s23FE     :
    /s23\s*plus|s23\+/i.test(t) ? media.products.s23Plus :
    /s23/i.test(t)          ? media.products.s23       :
    /s22/i.test(t)          ? media.products.s22       :
    /s21\s*plus|s21\+/i.test(t) ? media.products.s21Plus :
    /s21/i.test(t)          ? media.products.s21       :
    /s20/i.test(t)          ? media.products.s20       :
    /note\s*20\s*ultra/i.test(t) ? media.products.note20Ultra :
    /note\s*20/i.test(t)    ? media.products.note20    :
    /note\s*10\s*plus/i.test(t) ? media.products.note10Plus :
    /note\s*10/i.test(t)    ? media.products.note10    :
    /note\s*9/i.test(t)     ? media.products.note9     :
    /note\s*8/i.test(t)     ? media.products.note8     :
    /fold\s*[67]/i.test(t)  ? media.products.fold6     :
    /fold\s*[45]/i.test(t)  ? media.products.fold5     :
    /fold\s*3/i.test(t)     ? media.products.fold3     :
    /flip/i.test(t)         ? media.products.flip5     :
    /a55/i.test(t)          ? media.products.a55       :
    /a54/i.test(t)          ? media.products.a54       :
    /a34/i.test(t)          ? media.products.a34       :
    /a13/i.test(t)          ? media.products.a13       :
    /s8|s9|s10/i.test(t)    ? media.products.s10       :
    /retail|shop|reseller/i.test(t) ? media.editorial.retail :
    /stock|inventory|warehouse/i.test(t) ? media.editorial.stock :
    /inspect|grade|quality/i.test(t) ? media.editorial.inspection :
    media.editorial.devices  // default fallback

  // Skip relative paths — they're local files not fetchable by this server
  if (imageUrl.startsWith('/')) return null

  try {
    const imgResponse = await fetch(imageUrl, { signal: AbortSignal.timeout(15_000) })
    if (!imgResponse.ok) return null
    const buffer = await imgResponse.arrayBuffer()
    const contentType = imgResponse.headers.get('content-type') ?? 'image/jpeg'
    const ext = contentType.includes('png') ? 'png' : 'jpg'

    const asset = await sanityClient.assets.upload(
      'image',
      Buffer.from(buffer),
      { contentType, filename: `article-main-image.${ext}` }
    )

    return {
      _type: 'image',
      asset: { _type: 'reference', _ref: asset._id },
      alt,
    }
  } catch (err) {
    console.warn('[generateArticle] mainImage upload failed; continuing without image.', err)
    return null
  }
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
  return callAI(prompt, { maxTokens, json: true, label: 'generateArticle' })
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
  "metaTitle": "SEO meta title — MUST be under 60 characters including spaces",
  "metaDescription": "SEO meta description — MUST be between 130 and 155 characters including spaces",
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

CRITICAL — return ONLY a valid JSON array. Every object MUST have:
- "_type": "block"  (always this exact value, never "paragraph", "heading", or anything else)
- "style": one of "normal", "h2", "h3", "h4"  (never "h1", never omit)
- "children": array of span objects, each with "_type": "span" and "text": "..."
- "markDefs": []

Example of the ONLY valid format:
[
  { "_type": "block", "style": "h2", "markDefs": [], "children": [{ "_type": "span", "text": "Section heading" }] },
  { "_type": "block", "style": "normal", "markDefs": [], "children": [{ "_type": "span", "text": "Paragraph text here." }] }
]

Return ONLY the JSON array. No markdown. No code fences. No extra keys.`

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
  const bodyRaw = tryParseJson<unknown>(rawBody, '[generateArticle] Failed to parse body')

  // The model sometimes wraps the array in an object, e.g. {"body":[...]} or {"blocks":[...]}
  let bodyBlocks: ArticleResponse['body']
  if (Array.isArray(bodyRaw)) {
    bodyBlocks = bodyRaw as ArticleResponse['body']
  } else if (bodyRaw && typeof bodyRaw === 'object') {
    const obj = bodyRaw as Record<string, unknown>
    const extracted = obj['body'] ?? obj['blocks'] ?? obj['content'] ?? obj['article']
    if (Array.isArray(extracted)) {
      bodyBlocks = extracted as ArticleResponse['body']
    } else {
      throw new Error(`[generateArticle] Body response was not an array. Keys: ${Object.keys(obj).join(', ')}. Raw: ${rawBody.slice(0, 200)}`)
    }
  } else {
    throw new Error(`[generateArticle] Body response was not an array or object. Raw: ${rawBody.slice(0, 200)}`)
  }

  // Merge into the shape the rest of the code expects
  // Hard-enforce schema limits regardless of what the AI returned
  const parsed: ArticleResponse = {
    title: meta.title,
    excerpt: meta.excerpt,
    metaTitle: (meta.metaTitle ?? '').slice(0, 60),
    metaDescription: (meta.metaDescription ?? '').slice(0, 160),
    estimatedReadTimeMin: meta.estimatedReadTimeMin ?? 5,
    body: bodyBlocks,
    faqs: meta.faqs ?? [],
  }

  void rawContent // suppress unused warning

  // 7. Upload main image and create the blogPost document in Sanity
  const nanoid = () => Math.random().toString(36).slice(2, 10)

  const mainImage = await uploadMainImage(parsed.title, parsed.title)

  // Ensure every body block and its children have a _key.
  // Also ensure markDefs entries have _key — Sanity requires it for all array items.
  // Normalise blocks that the AI returned in wrong shapes:
  //   - missing _type → set to "block"
  //   - wrong _type (e.g. "paragraph") → set to "block"
  //   - flat { text, style } without children → wrap into children array
  //   - style "h1" → downgrade to "h2" (not in schema)
  //   - style missing → default to "normal"
  const VALID_STYLES = new Set(['normal', 'h2', 'h3', 'h4', 'blockquote'])

  const bodyWithKeys = (parsed.body ?? []).map((block) => {
    const b = block as unknown as Record<string, unknown>

    // Normalise _type
    const blockType = '_type'
    if (!b[blockType] || b[blockType] !== 'block') b[blockType] = 'block'

    // Normalise style
    let style = (b.style as string | undefined) ?? 'normal'
    if (style === 'h1') style = 'h2'
    if (!VALID_STYLES.has(style)) style = 'normal'
    b.style = style

    // If the AI returned a flat { text } instead of children array, wrap it
    let children = b.children as Array<Record<string, unknown>> | undefined
    if (!Array.isArray(children)) {
      const flatText = typeof b.text === 'string' ? b.text : ''
      children = [{ _type: 'span', text: flatText }]
      delete b.text
    }

    return {
      ...b,
      _key: (b._key as string | undefined) ?? nanoid(),
      children: children.map((child) => ({
        ...child,
        _type: child._type ?? 'span',
        _key: (child._key as string | undefined) ?? nanoid(),
      })),
      markDefs: Array.isArray(b.markDefs)
        ? (b.markDefs as Array<Record<string, unknown>>).map((def) => ({
            ...def,
            _key: (def._key as string | undefined) ?? nanoid(),
          }))
        : [],
    }
  })

  // Ensure every FAQ has a _key
  const faqsWithKeys = (parsed.faqs ?? []).map((faq) => ({
    ...faq,
    _key: (faq as { _key?: string })._key ?? nanoid(),
  }))

  // Final safety pass — fix anything the normalizer missed before it touches Sanity
  const safeBody = bodyWithKeys.map((block) => {
    const b = { ...(block as unknown as Record<string, unknown>) }

    if (!b._key)          b._key = nanoid()
    if (b._type !== 'block') b._type = 'block'
    if (!b.style || b.style === 'h1') b.style = b.style === 'h1' ? 'h2' : 'normal'
    if (!Array.isArray(b.markDefs)) b.markDefs = []

    // Flat { text } block — wrap into children
    if (!Array.isArray(b.children)) {
      b.children = [{ _type: 'span', _key: nanoid(), text: typeof b.text === 'string' ? b.text : '' }]
      delete b.text
    }

    b.children = (b.children as Array<Record<string, unknown>>).map((c) => ({
      ...c,
      _type: c._type ?? 'span',
      _key:  (c._key as string | undefined) ?? nanoid(),
    }))

    b.markDefs = (b.markDefs as Array<Record<string, unknown>>).map((d) => ({
      ...d,
      _key: (d._key as string | undefined) ?? nanoid(),
    }))

    return b
  })

  const post = await sanityClient.create({
    _type: 'blogPost',
    title: parsed.title,
    slug: { _type: 'slug', current: generateSlug(parsed.title) },
    excerpt: parsed.excerpt,
    ...(mainImage ? { mainImage } : {}),
    body: safeBody,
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
