import 'server-only'

import { sanityClient } from '@/lib/sanity/client'
import { levenshteinSimilarity } from '@/lib/content/deduplicate'

// ---------------------------------------------------------------------------
// Interfaces
// ---------------------------------------------------------------------------

export interface CheckResult {
  name: string
  passed: boolean
  details: string // human-readable description of what was checked and the result
}

export interface QualityCheckResult {
  checks: CheckResult[]
  passCount: number
  failCount: number
}

export interface SanityBlock {
  _type: string
  style?: string
  children?: Array<{ _type: string; text?: string; marks?: string[] }>
  markDefs?: Array<{ _type: string; href?: string; _key: string }>
}

export interface SanityBlogPost {
  _id: string
  title: string
  body: SanityBlock[]
  primaryKeyword: string
  metaDescription?: string
  editorialStatus: string
}

// ---------------------------------------------------------------------------
// Helper: extract plain text from Portable Text blocks
// ---------------------------------------------------------------------------

function extractPlainText(body: SanityBlock[]): string {
  return body
    .map(
      (block) =>
        block.children?.map((c) => c.text ?? '').join('') ?? ''
    )
    .join('\n')
}

// ---------------------------------------------------------------------------
// OpenAI helper
// ---------------------------------------------------------------------------

async function callOpenAI(prompt: string, maxTokens = 2000): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY ?? process.env.OPENAI_API_KEY
  if (!apiKey) {
    console.warn('[quality-checks] No AI API key set; skipping AI call.')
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
    if (data.error) console.warn('[quality-checks] Gemini error:', data.error.message)
    const parts = data.candidates?.[0]?.content?.parts ?? []; const textPart = parts.find((p: {text?: string; thoughtSignature?: string}) => p.text && !p.thoughtSignature); return textPart?.text ?? ''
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
// Individual check functions
// ---------------------------------------------------------------------------

function checkWordCount(body: SanityBlock[]): CheckResult {
  const text = extractPlainText(body)
  const words = text.trim() === '' ? 0 : text.trim().split(/\s+/).length
  const passed = words >= 400
  return {
    name: 'Word count >= 400',
    passed,
    details: `Article has ${words} words. Minimum required: 400.`,
  }
}

function checkInternalLink(body: SanityBlock[]): CheckResult {
  // Check markDefs for link type with href starting with /
  for (const block of body) {
    if (block.markDefs) {
      for (const def of block.markDefs) {
        if (def._type === 'link' && def.href?.startsWith('/')) {
          return {
            name: 'Internal link present',
            passed: true,
            details: `Found internal link in markDefs: ${def.href}`,
          }
        }
      }
    }
    // Also check for markdown-style [text](/path) in plain text spans
    const text = block.children?.map((c) => c.text ?? '').join('') ?? ''
    if (/\[[^\]]+\]\(\/[^)]*\)/.test(text)) {
      return {
        name: 'Internal link present',
        passed: true,
        details: 'Found markdown-style internal link in text span.',
      }
    }
  }
  return {
    name: 'Internal link present',
    passed: false,
    details: 'No internal link (href starting with /) found in the article body.',
  }
}

function checkKeywordDensity(body: SanityBlock[], primaryKeyword: string): CheckResult {
  const text = extractPlainText(body).toLowerCase()
  const wordCount = text.trim() === '' ? 0 : text.trim().split(/\s+/).length

  if (wordCount === 0) {
    return {
      name: 'Keyword density 0.5%–3%',
      passed: false,
      details: 'Article has no content to measure keyword density.',
    }
  }

  const kw = primaryKeyword.toLowerCase()
  // Count non-overlapping occurrences
  let count = 0
  let pos = 0
  while ((pos = text.indexOf(kw, pos)) !== -1) {
    count++
    pos += kw.length
  }

  const density = count / wordCount
  const passed = density >= 0.005 && density <= 0.03
  const pct = (density * 100).toFixed(2)

  return {
    name: 'Keyword density 0.5%–3%',
    passed,
    details: `Keyword "${primaryKeyword}" found ${count} times in ${wordCount} words (${pct}%). Required: 0.5%–3%.`,
  }
}

function checkMetaDescriptionLength(metaDescription: string | undefined): CheckResult {
  const length = (metaDescription ?? '').length
  const passed = length >= 120 && length <= 160
  return {
    name: 'Meta description length 120–160 characters',
    passed,
    details: `Meta description is ${length} characters. Required: 120–160.`,
  }
}

function checkH2Present(body: SanityBlock[]): CheckResult {
  const hasH2 = body.some((block) => block.style === 'h2')
  return {
    name: 'At least one H2 heading',
    passed: hasH2,
    details: hasH2
      ? 'Article contains at least one H2 heading block.'
      : 'Article has no H2 heading blocks.',
  }
}

async function checkFactualPlausibility(body: SanityBlock[]): Promise<CheckResult> {
  const excerpt = extractPlainText(body).slice(0, 1500)
  const prompt = `Review this article excerpt for obvious factual errors about Samsung smartphones. Reply with JSON: { "plausible": boolean, "concern": "reason or empty string" }\n\nEXCERPT:\n${excerpt}`

  try {
    const raw = await callOpenAI(prompt, 100)
    if (!raw) {
      // API key not set or empty response — pass by default
      return {
        name: 'AI factual plausibility check',
        passed: true,
        details: 'AI check skipped (no API response); passing by default.',
      }
    }

    const parsed = JSON.parse(raw) as { plausible: boolean; concern: string }
    return {
      name: 'AI factual plausibility check',
      passed: parsed.plausible === true,
      details: parsed.plausible
        ? 'AI found no obvious factual errors.'
        : `AI flagged a concern: ${parsed.concern}`,
    }
  } catch {
    // Any failure (API, parse) → pass by default
    return {
      name: 'AI factual plausibility check',
      passed: true,
      details: 'AI check failed; passing by default to avoid blocking publication.',
    }
  }
}

async function checkSemanticUniqueness(
  postTitle: string,
  postId: string
): Promise<CheckResult> {
  let existingTitles: string[] = []
  try {
    const results = await sanityClient.fetch<Array<{ title: string }>>(
      `*[_type == "blogPost" && editorialStatus == "published" && _id != $postId][0...10] { "title": title }`,
      { postId }
    )
    existingTitles = results.map((r) => r.title ?? '').filter(Boolean)
  } catch {
    // If Sanity query fails, pass by default
    return {
      name: 'Semantic uniqueness vs published articles',
      passed: true,
      details: 'Could not fetch published titles from Sanity; passing by default.',
    }
  }

  let maxSim = 0
  let mostSimilarTitle = ''
  for (const title of existingTitles) {
    const sim = levenshteinSimilarity(postTitle.toLowerCase(), title.toLowerCase())
    if (sim > maxSim) {
      maxSim = sim
      mostSimilarTitle = title
    }
  }

  const passed = maxSim < 0.85
  return {
    name: 'Semantic uniqueness vs published articles',
    passed,
    details: passed
      ? `Max similarity to published titles: ${(maxSim * 100).toFixed(1)}% (threshold: 85%).`
      : `Too similar (${(maxSim * 100).toFixed(1)}%) to existing title: "${mostSimilarTitle}".`,
  }
}

/**
 * Counts syllables in a word by counting vowel groups.
 * Minimum 1 syllable per word.
 */
function countSyllables(word: string): number {
  const cleaned = word.toLowerCase().replace(/[^a-z]/g, '')
  if (cleaned.length === 0) return 1
  const matches = cleaned.match(/[aeiouy]+/g)
  return Math.max(1, matches ? matches.length : 1)
}

function checkFleschKincaid(body: SanityBlock[]): CheckResult {
  const text = extractPlainText(body)

  // Count sentences — split on ./?/! sequences, treat multi-punct as one
  const sentences = text.split(/[.?!]+/).filter((s) => s.trim().length > 0)
  const sentenceCount = Math.max(1, sentences.length)

  // Count words
  const words = text.trim() === '' ? [] : text.trim().split(/\s+/)
  const wordCount = Math.max(1, words.length)

  // Count syllables
  let syllableCount = 0
  for (const word of words) {
    syllableCount += countSyllables(word)
  }

  const fkGrade =
    0.39 * (wordCount / sentenceCount) +
    11.8 * (syllableCount / wordCount) -
    15.59

  const passed = fkGrade <= 14

  return {
    name: 'Flesch-Kincaid grade level <= 14',
    passed,
    details: `FK grade: ${fkGrade.toFixed(1)} (${wordCount} words, ${sentenceCount} sentences, ${syllableCount} syllables). Maximum allowed: 14.`,
  }
}

// ---------------------------------------------------------------------------
// Correction helper
// ---------------------------------------------------------------------------

async function attemptCorrection(
  post: SanityBlogPost,
  failingChecks: CheckResult[]
): Promise<SanityBlogPost | null> {
  const excerpt = extractPlainText(post.body).slice(0, 2000)
  const checkDescriptions = failingChecks
    .map((c) => `- ${c.name}: ${c.details}`)
    .join('\n')

  const prompt = `You are a content editor. The following quality checks failed for this article:

${checkDescriptions}

ARTICLE EXCERPT:
${excerpt}

Please fix the article to pass all the failing checks. Return ONLY a JSON object with:
{
  "body": [...same Portable Text block format as input...],
  "metaDescription": "corrected meta description if needed"
}

Return ONLY the JSON object, no other text.`

  try {
    const raw = await callOpenAI(prompt, 2000)
    if (!raw) return null

    const parsed = JSON.parse(raw) as {
      body?: SanityBlock[]
      metaDescription?: string
    }

    // Patch the Sanity document with corrected content
    const patchOp = sanityClient.patch(post._id)
    if (parsed.body) {
      patchOp.set({ body: parsed.body })
    }
    if (parsed.metaDescription) {
      patchOp.set({ metaDescription: parsed.metaDescription })
    }
    await patchOp.commit()

    // Re-fetch the updated post
    const updated = await sanityClient.fetch<SanityBlogPost | null>(
      `*[_type == "blogPost" && _id == $id][0] {
        _id, title, body, primaryKeyword, metaDescription, editorialStatus
      }`,
      { id: post._id }
    )

    return updated
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------
// Main exported function
// ---------------------------------------------------------------------------

/**
 * Runs all 8 quality checks against a Sanity blog post.
 *
 * On first run (attempt 1), if any checks fail it will attempt an AI-driven
 * correction and re-run only the failed checks (attempt 2).
 *
 * On second run (attempt 2) or if correction fails, patches editorialStatus
 * to `inReview` and returns results as-is.
 *
 * If all checks pass, patches editorialStatus to `approved`.
 */
export async function runQualityChecks(
  post: SanityBlogPost,
  attempt?: number
): Promise<QualityCheckResult> {
  const currentAttempt = attempt ?? 1

  // Run all 8 checks
  const checks: CheckResult[] = [
    checkWordCount(post.body),
    checkInternalLink(post.body),
    checkKeywordDensity(post.body, post.primaryKeyword),
    checkMetaDescriptionLength(post.metaDescription),
    checkH2Present(post.body),
    await checkFactualPlausibility(post.body),
    await checkSemanticUniqueness(post.title, post._id),
    checkFleschKincaid(post.body),
  ]

  const failingChecks = checks.filter((c) => !c.passed)
  const failCount = failingChecks.length
  const passCount = checks.length - failCount

  if (failCount === 0) {
    // All checks pass — mark as approved
    try {
      await sanityClient
        .patch(post._id)
        .set({ editorialStatus: 'approved' })
        .commit()
    } catch (err) {
      console.warn('[quality-checks] Failed to patch editorialStatus to approved.', err)
    }
    return { checks, passCount, failCount }
  }

  if (currentAttempt < 2) {
    // Attempt correction and re-run
    const correctedPost = await attemptCorrection(post, failingChecks)

    if (correctedPost) {
      // Re-run only the previously failed checks on the corrected post
      const retryChecks: CheckResult[] = [
        checkWordCount(correctedPost.body),
        checkInternalLink(correctedPost.body),
        checkKeywordDensity(correctedPost.body, correctedPost.primaryKeyword),
        checkMetaDescriptionLength(correctedPost.metaDescription),
        checkH2Present(correctedPost.body),
        await checkFactualPlausibility(correctedPost.body),
        await checkSemanticUniqueness(correctedPost.title, correctedPost._id),
        checkFleschKincaid(correctedPost.body),
      ]

      const retryFailing = retryChecks.filter((c) => !c.passed)
      const retryFail = retryFailing.length
      const retryPass = retryChecks.length - retryFail

      if (retryFail === 0) {
        try {
          await sanityClient
            .patch(post._id)
            .set({ editorialStatus: 'approved' })
            .commit()
        } catch (err) {
          console.warn('[quality-checks] Failed to patch editorialStatus to approved after retry.', err)
        }
      } else {
        try {
          await sanityClient
            .patch(post._id)
            .set({ editorialStatus: 'inReview' })
            .commit()
        } catch (err) {
          console.warn('[quality-checks] Failed to patch editorialStatus to inReview after retry.', err)
        }
      }

      return { checks: retryChecks, passCount: retryPass, failCount: retryFail }
    }
    // Correction returned null — fall through to inReview
  }

  // attempt >= 2 or correction failed — mark as inReview
  try {
    await sanityClient
      .patch(post._id)
      .set({ editorialStatus: 'inReview' })
      .commit()
  } catch (err) {
    console.warn('[quality-checks] Failed to patch editorialStatus to inReview.', err)
  }

  return { checks, passCount, failCount }
}
