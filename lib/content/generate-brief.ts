import 'server-only'

import { sanityClient } from '@/lib/sanity/client'
import { readMultipleDocuments } from '@/lib/google/docs'
import { callAI } from '@/lib/content/ai'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface ContentIdea {
  _id: string
  title: string
  summary: string
  searchIntent: string
  primaryKeyword: string
  secondaryKeywords: string[]
  targetAudience: string
  sourceDocumentIds: string[]
}

interface ArticleOutlineItem {
  style: string
  text: string
}

interface BriefResponse {
  articleOutline: ArticleOutlineItem[]
  aeoQuestions: Array<string | { question?: string }>
  secondaryKeywords: string[]
  estimatedReadTimeMin: number
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function callOpenAI(prompt: string, maxTokens = 2000): Promise<string> {
  return callAI(prompt, { maxTokens, json: true, label: 'generateBrief' })
}

// ---------------------------------------------------------------------------
// Exported function
// ---------------------------------------------------------------------------

/**
 * Generates an article brief for a `contentIdea` document and patches it in
 * Sanity with the outline, AEO questions, and secondary keywords.
 *
 * Throws if the contentIdea is not found.
 */
export async function generateBrief(ideaId: string): Promise<void> {
  // 1. Fetch the contentIdea from Sanity
  const idea = await sanityClient.fetch<ContentIdea | null>(
    `*[_type == "contentIdea" && _id == $ideaId][0] {
      _id,
      title,
      summary,
      searchIntent,
      primaryKeyword,
      secondaryKeywords,
      targetAudience,
      sourceDocumentIds
    }`,
    { ideaId }
  )

  if (!idea) {
    throw new Error(`ContentIdea not found: ${ideaId}`)
  }

  // 2. Load source documents if available
  let sourceContent = ''
  if ((idea.sourceDocumentIds ?? []).length > 0) {
    try {
      const docs = await readMultipleDocuments(idea.sourceDocumentIds)
      sourceContent = docs.map((d) => d.content).join('\n\n')
    } catch (err) {
      console.warn('[generateBrief] Failed to load source documents; continuing without them.', err)
    }
  }

  // 3. Build prompt
  const truncatedSource = sourceContent.slice(0, 2000)

  const prompt = `You are an editorial strategist for a B2B wholesale Samsung smartphone business targeting African importers and retailers.

TOPIC: ${idea.title}
SUMMARY: ${idea.summary}
PRIMARY KEYWORD: ${idea.primaryKeyword}
SEARCH INTENT: ${idea.searchIntent}
TARGET AUDIENCE: ${idea.targetAudience}

SOURCE MATERIAL:
${truncatedSource || '(none)'}

Return a JSON object with EXACTLY these four keys — do not omit any:

{
  "articleOutline": [
    {"style": "h2", "text": "Section title"},
    {"style": "h3", "text": "Subsection title"}
  ],
  "aeoQuestions": [
    "Question 1 this article directly answers?",
    "Question 2 this article directly answers?",
    "Question 3 this article directly answers?",
    "Question 4 this article directly answers?",
    "Question 5 this article directly answers?"
  ],
  "secondaryKeywords": ["keyword one", "keyword two", "keyword three", "keyword four"],
  "estimatedReadTimeMin": 5
}

Rules:
- articleOutline must have 5-7 items mixing h2 and h3 styles
- aeoQuestions must have EXACTLY 5 questions as plain strings, specific to the topic
- secondaryKeywords must have 3-5 items as plain strings
- Return ONLY the JSON object, no markdown, no explanation`

  // 4. Call OpenAI
  const rawContent = await callOpenAI(prompt)
  if (!rawContent) {
    throw new Error('[generateBrief] Empty response from OpenAI.')
  }

  // 5. Parse response — strip non-ASCII chars that Gemini sometimes emits
  function cleanJson(raw: string): string {
    return raw
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .replace(/[^\x20-\x7E\n\r\t]/g, ' ')
      .trim()
  }

  let parsed: BriefResponse
  try {
    parsed = JSON.parse(cleanJson(rawContent)) as BriefResponse
  } catch (err) {
    // Try recovering truncated JSON at last complete object
    const cleaned = cleanJson(rawContent)
    const lastBrace = cleaned.lastIndexOf('}')
    if (lastBrace > 0) {
      try {
        parsed = JSON.parse(cleaned.slice(0, lastBrace + 1) + '}') as BriefResponse
      } catch {
        throw new Error(`[generateBrief] Failed to parse AI response as JSON: ${String(err)}. Raw: ${rawContent.slice(0, 200)}`)
      }
    } else {
      throw new Error(`[generateBrief] Failed to parse AI response as JSON: ${String(err)}`)
    }
  }

  // 6. Patch the Sanity contentIdea document
  //    - articleOutline must be Portable Text blocks (array of block with _key, _type, children)
  //    - aeoQuestions must be plain strings
  const nanoid = () => Math.random().toString(36).slice(2, 10)

  const articleOutlineBlocks = (parsed.articleOutline ?? []).map((item) => ({
    _type: 'block',
    _key: nanoid(),
    style: (item as { style?: string; text?: string }).style ?? 'normal',
    children: [
      {
        _type: 'span',
        _key: nanoid(),
        text: (item as { style?: string; text?: string }).text ?? '',
        marks: [],
      },
    ],
    markDefs: [],
  }))

  // aeoQuestions: flatten objects to strings if AI returned objects
  const aeoQuestions = (parsed.aeoQuestions ?? []).map((q) =>
    typeof q === 'string' ? q : (q as { question?: string }).question ?? String(q)
  )

  if (aeoQuestions.length === 0) {
    throw new Error('[generateBrief] AI returned no aeoQuestions.')
  }
  if ((parsed.secondaryKeywords ?? []).length === 0) {
    throw new Error('[generateBrief] AI returned no secondaryKeywords.')
  }

  await sanityClient
    .patch(ideaId)
    .set({
      articleOutline: articleOutlineBlocks,
      aeoQuestions,
      secondaryKeywords: parsed.secondaryKeywords,
      status: 'briefReady',
    })
    .commit()
}
