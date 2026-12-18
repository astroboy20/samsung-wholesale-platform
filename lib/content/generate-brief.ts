import 'server-only'

import { sanityClient } from '@/lib/sanity/client'
import { readMultipleDocuments } from '@/lib/google/docs'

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
  const apiKey = process.env.GEMINI_API_KEY ?? process.env.OPENAI_API_KEY
  if (!apiKey) {
    console.warn('[generateBrief] No AI API key set; skipping AI call.')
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
    if (data.error) console.warn('[generateBrief] Gemini error:', data.error.message)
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
${truncatedSource}

Generate a detailed article brief including:
1. Article outline with H2 and H3 headings (5-7 sections)
2. 5 AEO (Answer Engine Optimization) questions this article should answer
3. 3-5 secondary keywords
4. Estimated read time in minutes (based on a 400-600 word article)

Return JSON with this exact shape:
{
  "articleOutline": [{"style": "h2", "text": "Section title"}, {"style": "h3", "text": "Subsection"}],
  "aeoQuestions": ["question1", "question2", ...],
  "secondaryKeywords": ["kw1", "kw2", ...],
  "estimatedReadTimeMin": 5
}

Return ONLY the JSON object, no other text.`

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
