import 'server-only'

import { sanityClient } from '@/lib/sanity/client'
import { listSubfolderDocuments } from '@/lib/google/drive'
import { readMultipleDocuments } from '@/lib/google/docs'
import { createServerClient } from '@/lib/supabase/server'
import { scoreTopic } from '@/lib/content/score-topics'
import { checkDuplicate } from '@/lib/content/deduplicate'
import { generateBrief } from '@/lib/content/generate-brief'
import { generateArticle } from '@/lib/content/generate-article'
import { runQualityChecks, type SanityBlogPost } from '@/lib/content/quality-checks'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface DiscoveryResult {
  proposed: number          // total candidates proposed by AI
  saved: number             // contentIdea docs created in Sanity
  skippedDuplicate: number
  skippedLowScore: number
  qualityPassed: number     // articles that passed all 8 quality checks
  qualityFailed: number     // articles set to inReview after failing quality checks
  errors: string[]          // non-fatal error messages (never throw)
}

interface AiCandidateTopic {
  title: string
  summary: string
  primaryKeyword: string
  searchIntent: string
  targetAudience: string
  sourceDocumentSnippets: string[]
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
 * Returns the next occurrence of a given ISO weekday (0=Sun, 1=Mon, 2=Tue,
 * 3=Wed, 4=Thu, 5=Fri, 6=Sat) at 09:00 WAT (UTC+1).
 */
function getNextWeekday(dayOfWeek: 2 | 5): Date {
  const now = new Date()
  const result = new Date(now)

  // Find how many days until the target weekday
  const currentDay = now.getDay() // 0 = Sunday
  let daysUntil = dayOfWeek - currentDay
  if (daysUntil <= 0) daysUntil += 7

  result.setDate(now.getDate() + daysUntil)
  // 09:00 WAT = 08:00 UTC
  result.setUTCHours(8, 0, 0, 0)
  return result
}

async function callOpenAI(prompt: string, maxTokens = 2000): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY ?? process.env.OPENAI_API_KEY
  if (!apiKey) {
    console.warn('[discover-topics] No AI API key set; cannot call AI provider.')
    return ''
  }

  // Gemini API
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
    if (!response.ok) {
      const errText = await response.text().catch(() => '(unreadable)')
      const msg = `Gemini HTTP ${response.status}: ${errText.slice(0, 200)}`
      console.error('[discover-topics]', msg)
      result.errors.push(msg)
      return result
    }
    const data = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string; thoughtSignature?: string }> } }>
      error?: { message?: string }
    }
    if (data.error) {
      const msg = `Gemini API error: ${data.error.message}`
      console.error('[discover-topics]', msg)
      result.errors.push(msg)
      return result
    }
    const parts = data.candidates?.[0]?.content?.parts ?? []
    const textPart = parts.find((p: {text?: string; thoughtSignature?: string}) => p.text && !p.thoughtSignature)
    const text = textPart?.text ?? ''
    if (!text) console.warn('[discover-topics] Gemini returned no text. Full response:', JSON.stringify(data).slice(0, 300))
    return text
  }

  // OpenAI fallback
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'gpt-4o-mini',
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.7,
      max_tokens: maxTokens,
    }),
  })
  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>
  }
  return data.choices?.[0]?.message?.content ?? ''
}

// ---------------------------------------------------------------------------
// Main exported function
// ---------------------------------------------------------------------------

/**
 * Runs the weekly content discovery pipeline:
 * 1. Load source documents from Google Drive
 * 2. Query Supabase for live inventory
 * 3. Query Sanity for existing titles
 * 4. Call AI to propose topic candidates
 * 5. Score and filter candidates
 * 6. For top 2 qualifying topics: create contentIdea → generateBrief →
 *    generateArticle → runQualityChecks → schedule or flag for review
 *
 * Never throws — all errors are captured in `result.errors`.
 */
export async function runWeeklyContentDiscovery(): Promise<DiscoveryResult> {
  const result: DiscoveryResult = {
    proposed: 0,
    saved: 0,
    skippedDuplicate: 0,
    skippedLowScore: 0,
    qualityPassed: 0,
    qualityFailed: 0,
    errors: [],
  }

  // -------------------------------------------------------------------------
  // Step 1: Load source documents from Google Drive
  // -------------------------------------------------------------------------
  let sourceDocContent = ''
  try {
    const driveFiles = await listSubfolderDocuments()
    const docIds = driveFiles.map((f) => f.id).slice(0, 20)
    if (docIds.length > 0) {
      const docs = await readMultipleDocuments(docIds)
      sourceDocContent = docs
        .map((d) => `### ${d.name}\n${d.content}`)
        .join('\n\n')
    }
  } catch (err) {
    console.warn(
      '[discover-topics] Failed to load Google Drive source documents.',
      err
    )
    result.errors.push(
      `Google Drive load failed: ${err instanceof Error ? err.message : String(err)}`
    )
  }

  // -------------------------------------------------------------------------
  // Step 2: Query Supabase for live inventory
  // -------------------------------------------------------------------------
  let inventorySummary = ''
  try {
    const supabase = createServerClient()
    const { data: devices, error } = await supabase
      .from('devices')
      .select('model, series, grade, quantity_available, price_ngn')
      .in('status', ['Active', 'Low Stock'])
      .order('quantity_available', { ascending: false })
      .limit(30)

    if (error) throw error

    if (devices && devices.length > 0) {
      inventorySummary = (devices as DeviceRow[])
        .map(
          (d) =>
            `${d.model} ${d.series} ${d.grade} qty:${d.quantity_available} price:₦${d.price_ngn}`
        )
        .join('\n')
    }
  } catch (err) {
    console.warn(
      '[discover-topics] Failed to query Supabase inventory.',
      err
    )
    result.errors.push(
      `Supabase inventory query failed: ${err instanceof Error ? err.message : String(err)}`
    )
  }

  // -------------------------------------------------------------------------
  // Step 3: Query Sanity for existing titles
  // -------------------------------------------------------------------------
  let existingTitles: string[] = []
  try {
    const items = await sanityClient.fetch<Array<{ title: string }>>(
      `*[_type in ["contentIdea", "blogPost"]] { title }`
    )
    existingTitles = items.map((i) => i.title ?? '').filter(Boolean)
  } catch (err) {
    console.warn(
      '[discover-topics] Failed to query Sanity for existing titles.',
      err
    )
    result.errors.push(
      `Sanity titles query failed: ${err instanceof Error ? err.message : String(err)}`
    )
  }

  // -------------------------------------------------------------------------
  // Step 4: Build AI prompt and call AI provider
  // -------------------------------------------------------------------------
  if (!process.env.GEMINI_API_KEY && !process.env.OPENAI_API_KEY) {
    console.warn('[discover-topics] No AI API key set; returning early.')
    return result
  }

  const truncatedSourceContent = sourceDocContent.slice(0, 3000)

  const prompt = `You are a content strategist for a Nigerian B2B wholesale Samsung smartphone business.

LIVE INVENTORY (focus on models with highest quantity):
${inventorySummary || '(No live inventory data available)'}

SOURCE DOCUMENTS SUMMARY:
${truncatedSourceContent || '(No source documents available)'}

EXISTING TOPICS (avoid duplicates):
${existingTitles.join('\n')}

Propose 5-8 blog topic candidates for wholesale buyers (importers, retailers, resellers) in Africa.
Bias toward topics that help buyers understand or choose from currently available stock.
Keep summaries to ONE sentence only.

Return a JSON array with this exact shape:
[
  {
    "title": "string",
    "summary": "one sentence only",
    "primaryKeyword": "main SEO keyword",
    "searchIntent": "what buying decision this answers",
    "targetAudience": "specific buyer type",
    "sourceDocumentSnippets": []
  }
]

Return ONLY the JSON array. No markdown. No code fences. No explanation.`

  let candidates: AiCandidateTopic[] = []
  const rawContent = await callOpenAI(prompt, 8000)

  if (!rawContent) {
    result.errors.push('AI returned an empty response — check API key and quota.')
    return result
  }

  // Strip markdown code fences, non-ASCII chars, and control chars that break JSON.parse
  function cleanJson(raw: string): string {
    return raw
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .replace(/[^\x20-\x7E\n\r\t]/g, ' ') // keep only printable ASCII
      .trim()
  }

  try {
    candidates = JSON.parse(cleanJson(rawContent)) as AiCandidateTopic[]
    if (!Array.isArray(candidates)) {
      result.errors.push('AI response was not a JSON array.')
      return result
    }
  } catch {
    // Truncated response — find the last complete object by scanning for "},{"
    const cleaned = cleanJson(rawContent)
    let recovered = false

    // Try: truncate at last complete object boundary
    const lastCompleteObj = cleaned.lastIndexOf('},')
    if (lastCompleteObj > 0) {
      try {
        candidates = JSON.parse(cleaned.slice(0, lastCompleteObj + 1) + ']') as AiCandidateTopic[]
        if (Array.isArray(candidates)) recovered = true
      } catch { /* try next */ }
    }

    // Try: truncate at last closing brace
    if (!recovered) {
      const lastBrace = cleaned.lastIndexOf('}')
      if (lastBrace > 0) {
        try {
          candidates = JSON.parse(cleaned.slice(0, lastBrace + 1) + ']') as AiCandidateTopic[]
          if (Array.isArray(candidates)) recovered = true
        } catch { /* give up */ }
      }
    }

    if (!recovered) {
      result.errors.push(`Failed to parse AI response. Raw: ${rawContent.slice(0, 300)}`)
      return result
    }
  }

  result.proposed = candidates.length

  // When there are no source documents, evidenceQuality is always 0,
  // so lower the threshold accordingly (max possible score without docs = 18)
  const scoreThreshold = sourceDocContent.length > 0 ? 15 : 8

  // -------------------------------------------------------------------------
  // Step 5: Score and filter candidates
  // -------------------------------------------------------------------------
  interface ScoredCandidate extends AiCandidateTopic {
    score: number
    isDuplicate: boolean
  }

  const scored: ScoredCandidate[] = []

  for (const candidate of candidates) {
    const topicCandidate = {
      title: candidate.title,
      summary: candidate.summary,
      primaryKeyword: candidate.primaryKeyword,
      sourceDocumentSnippets: candidate.sourceDocumentSnippets ?? [],
    }

    const scoreResult = scoreTopic(topicCandidate, existingTitles)
    let isDuplicate = scoreResult.isDuplicate

    // Also check via checkDuplicate (hits Sanity too)
    try {
      const duplicateCheck = await checkDuplicate(
        candidate.primaryKeyword,
        existingTitles
      )
      if (duplicateCheck) isDuplicate = true
    } catch {
      // Non-fatal — if checkDuplicate fails, rely on the score-based check
    }

    if (isDuplicate) {
      result.skippedDuplicate++
    } else if (scoreResult.score < scoreThreshold) {
      result.skippedLowScore++
    }

    scored.push({
      ...candidate,
      score: scoreResult.score,
      isDuplicate,
    })
  }

  // -------------------------------------------------------------------------
  // Step 6: Process top 2 qualifying topics
  // -------------------------------------------------------------------------
  const qualifying = scored
    .filter((c) => !c.isDuplicate && c.score >= scoreThreshold)
    .sort((a, b) => b.score - a.score)
    .slice(0, 2)

  for (let i = 0; i < qualifying.length; i++) {
    const candidate = qualifying[i]

    try {
      // 6a. Create contentIdea in Sanity
      const newIdea = await sanityClient.create({
        _type: 'contentIdea',
        title: candidate.title,
        summary: candidate.summary,
        searchIntent: candidate.searchIntent,
        targetAudience: candidate.targetAudience,
        primaryKeyword: candidate.primaryKeyword,
        secondaryKeywords: [],
        aeoQuestions: [],
        priorityScore: candidate.score,
        priorityScoreExplanation: JSON.stringify(candidate.score),
        sourceDocumentIds: [],
        researchUrls: [],
        duplicateCheckKey: candidate.primaryKeyword
          .toLowerCase()
          .replace(/\s+/g, '-'),
        status: 'new',
      })

      const newIdeaId = newIdea._id
      result.saved++

      // 6b. Generate brief
      await generateBrief(newIdeaId)

      // 6c. Generate article — returns blogPost _id
      const blogPostId = await generateArticle(newIdeaId)

      // 6d. Fetch the new blogPost and run quality checks
      const blogPost = await sanityClient.fetch<SanityBlogPost | null>(
        `*[_type == "blogPost" && _id == $id][0] {
          _id, title, body, primaryKeyword, metaDescription, editorialStatus
        }`,
        { id: blogPostId }
      )

      if (!blogPost) {
        throw new Error(`Created blogPost ${blogPostId} not found in Sanity.`)
      }

      const qualityResult = await runQualityChecks(blogPost)

      // 6e / 6f: Schedule or flag based on quality check outcome
      if (qualityResult.failCount === 0) {
        // Determine schedule: first → next Tuesday 09:00 WAT, second → next Friday 09:00 WAT
        const scheduledDate = getNextWeekday(i === 0 ? 2 : 5)

        await sanityClient
          .patch(blogPostId)
          .set({
            scheduledPublishAt: scheduledDate.toISOString(),
            editorialStatus: 'approved',
          })
          .commit()

        result.qualityPassed++
      } else {
        // Quality checks failed — set to inReview and notify via Supabase Realtime
        await sanityClient
          .patch(blogPostId)
          .set({ editorialStatus: 'inReview' })
          .commit()

        try {
          const supabase = createServerClient()
          await supabase
            .channel('admin-notifications')
            .send({
              type: 'broadcast',
              event: 'quality_failed',
              payload: { title: candidate.title, ideaId: newIdeaId },
            })
        } catch (notifyErr) {
          console.warn(
            '[discover-topics] Failed to send Supabase Realtime notification.',
            notifyErr
          )
        }

        result.qualityFailed++
      }
    } catch (err) {
      const message = `Topic "${candidate.title}": ${err instanceof Error ? err.message : String(err)}`
      console.error('[discover-topics] Error processing topic:', message)
      result.errors.push(message)
    }
  }

  return result
}
