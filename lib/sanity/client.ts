import 'server-only'

import { createClient } from '@sanity/client'

const projectId = process.env.NEXT_PUBLIC_SANITY_PROJECT_ID
const dataset = process.env.NEXT_PUBLIC_SANITY_DATASET ?? 'production'
const apiVersion = process.env.NEXT_PUBLIC_SANITY_API_VERSION ?? '2024-01-01'

if (!projectId) {
  throw new Error(
    'Missing environment variable: NEXT_PUBLIC_SANITY_PROJECT_ID is required.'
  )
}

/**
 * Write-enabled Sanity client for server-side use only.
 * Uses the SANITY_API_TOKEN (editor or above) to create and update documents.
 * The `import 'server-only'` guard at the top of this file prevents it from
 * ever being bundled into the browser.
 *
 * Usage: import { sanityClient } from '@/lib/sanity/client'
 */
export const sanityClient = createClient({
  projectId,
  dataset,
  apiVersion,
  useCdn: false,
  token: process.env.SANITY_API_TOKEN,
})

/**
 * Read-only Sanity client for public-facing pages.
 * Uses the CDN for fast cached GROQ reads — no token required.
 * Safe to use in Server Components that render public blog content.
 *
 * Usage: import { sanityReadClient } from '@/lib/sanity/client'
 */
export const sanityReadClient = createClient({
  projectId,
  dataset,
  apiVersion,
  useCdn: true,
})
