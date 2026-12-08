import 'server-only'

import { levenshteinSimilarity } from '@/lib/content/deduplicate'

// ---------------------------------------------------------------------------
// Interfaces
// ---------------------------------------------------------------------------

export interface TopicCandidate {
  title: string
  summary: string
  primaryKeyword: string
  sourceDocumentSnippets: string[] // text excerpts from source docs supporting this topic
}

export interface ScoreBreakdown {
  businessRelevance: number      // 0–5: useful to wholesale buyers (phone purchasing decisions)
  searchIntent: number           // 0–5: answers a clear buying decision query
  evidenceQuality: number        // 0–5: claims supported by source doc snippets
  originality: number            // 0–5: meaningfully different from existingTitles
  practicalUsefulness: number    // 0–5: actionable comparisons or guidance
}

export interface ScoredTopic extends TopicCandidate {
  score: number          // sum of five criteria, max 25
  scoreBreakdown: ScoreBreakdown
  isDuplicate: boolean   // true if Levenshtein similarity > 0.85 to any existingTitle
}

// ---------------------------------------------------------------------------
// Scoring helpers
// ---------------------------------------------------------------------------

const WHOLESALE_BUYER_KEYWORDS = [
  'wholesale',
  'bulk',
  'pricing',
  'grade',
  'availability',
  'profit margin',
  'importer',
  'reseller',
  'retailer',
  'supplier',
  'stock',
  'quantity',
  'unit price',
  'moq',
]

const ACTIONABLE_WORDS = [
  'compare',
  'choose',
  'buy',
  'avoid',
  'check',
  'evaluate',
  'source',
]

function scoreBusinessRelevance(title: string, summary: string): number {
  const text = `${title} ${summary}`.toLowerCase()
  for (const kw of WHOLESALE_BUYER_KEYWORDS) {
    if (text.includes(kw)) return 5
  }
  // vaguely relevant — mentions devices/phones/models
  if (text.includes('samsung') || text.includes('galaxy') || text.includes('phone')) {
    return 3
  }
  return 1
}

function scoreSearchIntent(title: string): number {
  const lower = title.toLowerCase()
  if (
    lower.includes('?') ||
    lower.includes(' vs ') ||
    lower.startsWith('best ') ||
    lower.includes(' best ') ||
    lower.includes('how to') ||
    lower.includes('guide') ||
    lower.includes('which') ||
    lower.includes('what ')
  ) {
    return 5
  }
  // informational — not purely a brand name
  if (lower.includes(' ')) return 3
  return 1
}

function scoreEvidenceQuality(snippets: string[]): number {
  if (snippets.length >= 3) return 5
  if (snippets.length >= 1) return 3
  return 0
}

function scoreOriginality(
  title: string,
  existingTitles: string[]
): { score: number; isDuplicate: boolean } {
  if (existingTitles.length === 0) {
    return { score: 5, isDuplicate: false }
  }

  let maxSimilarity = 0
  for (const existing of existingTitles) {
    const sim = levenshteinSimilarity(title, existing)
    if (sim > maxSimilarity) maxSimilarity = sim
  }

  if (maxSimilarity >= 0.85) return { score: 0, isDuplicate: true }
  if (maxSimilarity >= 0.65) return { score: 1, isDuplicate: false }
  if (maxSimilarity >= 0.4) return { score: 3, isDuplicate: false }
  return { score: 5, isDuplicate: false }
}

function scorePracticalUsefulness(summary: string): number {
  const lower = summary.toLowerCase()
  for (const word of ACTIONABLE_WORDS) {
    if (lower.includes(word)) return 5
  }
  // descriptive — has content but not actionable
  if (lower.length > 50) return 3
  return 1
}

// ---------------------------------------------------------------------------
// Main exported function
// ---------------------------------------------------------------------------

/**
 * Scores a topic candidate against a list of existing titles.
 * Uses deterministic heuristics — no AI call required.
 */
export function scoreTopic(
  candidate: TopicCandidate,
  existingTitles: string[]
): ScoredTopic {
  const businessRelevance = scoreBusinessRelevance(
    candidate.title,
    candidate.summary
  )
  const searchIntent = scoreSearchIntent(candidate.title)
  const evidenceQuality = scoreEvidenceQuality(candidate.sourceDocumentSnippets)
  const { score: originality, isDuplicate } = scoreOriginality(
    candidate.title,
    existingTitles
  )
  const practicalUsefulness = scorePracticalUsefulness(candidate.summary)

  const scoreBreakdown: ScoreBreakdown = {
    businessRelevance,
    searchIntent,
    evidenceQuality,
    originality,
    practicalUsefulness,
  }

  const score =
    businessRelevance +
    searchIntent +
    evidenceQuality +
    originality +
    practicalUsefulness

  return {
    ...candidate,
    score,
    scoreBreakdown,
    isDuplicate,
  }
}
