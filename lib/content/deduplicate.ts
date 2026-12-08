import 'server-only'

import { sanityClient } from '@/lib/sanity/client'

/**
 * Computes the Levenshtein edit distance between two strings using the
 * classic dynamic-programming algorithm.
 */
function levenshteinDistance(a: string, b: string): number {
  const m = a.length
  const n = b.length

  // Build a (m+1) × (n+1) matrix
  const dp: number[][] = []
  for (let i = 0; i <= m; i++) {
    dp[i] = new Array(n + 1).fill(0) as number[]
    dp[i][0] = i
  }
  for (let j = 0; j <= n; j++) {
    dp[0][j] = j
  }

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (a[i - 1] === b[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1]
      } else {
        dp[i][j] =
          1 +
          Math.min(
            dp[i - 1][j],     // deletion
            dp[i][j - 1],     // insertion
            dp[i - 1][j - 1]  // substitution
          )
      }
    }
  }

  return dp[m][n]
}

/**
 * Returns a normalised similarity score between 0 and 1.
 * 1 means the strings are identical; 0 means maximally different.
 * Both strings are lowercased and trimmed before comparison.
 */
export function levenshteinSimilarity(a: string, b: string): number {
  const na = a.toLowerCase().trim()
  const nb = b.toLowerCase().trim()

  if (na === nb) return 1
  const maxLen = Math.max(na.length, nb.length)
  if (maxLen === 0) return 1

  return 1 - levenshteinDistance(na, nb) / maxLen
}

/**
 * Checks whether `keyword` is a near-duplicate of any title in
 * `existingTitles` OR any published/approved Sanity blogPost title.
 *
 * Returns `true` if the highest Levenshtein similarity >= 0.85.
 * Never throws — if the Sanity query fails, it falls back to the provided
 * `existingTitles` list only.
 */
export async function checkDuplicate(
  keyword: string,
  existingTitles: string[]
): Promise<boolean> {
  const normKeyword = keyword.toLowerCase().trim()

  // Check provided titles first
  for (const title of existingTitles) {
    if (levenshteinSimilarity(normKeyword, title) >= 0.85) {
      return true
    }
  }

  // Also query Sanity for published/approved post titles not already in the list
  let sanityTitles: string[] = []
  try {
    const results = await sanityClient.fetch<Array<{ title: string }>>(
      `*[_type == "blogPost" && editorialStatus in ["published", "approved"]] { "title": title }`
    )
    // Keep only titles not already in existingTitles to avoid double-checking
    const existingSet = new Set(existingTitles.map((t) => t.toLowerCase().trim()))
    sanityTitles = results
      .map((r) => r.title ?? '')
      .filter((t) => t.length > 0 && !existingSet.has(t.toLowerCase().trim()))
  } catch (err) {
    console.warn(
      '[checkDuplicate] Sanity query failed; falling back to existingTitles only.',
      err
    )
  }

  for (const title of sanityTitles) {
    if (levenshteinSimilarity(normKeyword, title) >= 0.85) {
      return true
    }
  }

  return false
}
