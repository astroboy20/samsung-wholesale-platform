/**
 * One-time script: adds missing _key to body blocks, children, and markDefs
 * on all existing blogPost documents in Sanity.
 *
 * Run from the samsung-wholesale-platform directory:
 *   node scripts/patch-body-keys.mjs
 */

import { createClient } from '@sanity/client'
import { randomBytes } from 'crypto'
import * as dotenv from 'dotenv'
import { resolve } from 'path'
import { fileURLToPath } from 'url'
import { dirname } from 'path'

const __dirname = dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: resolve(__dirname, '../.env') })

const client = createClient({
  projectId: process.env.NEXT_PUBLIC_SANITY_PROJECT_ID,
  dataset: process.env.NEXT_PUBLIC_SANITY_DATASET ?? 'production',
  apiVersion: process.env.NEXT_PUBLIC_SANITY_API_VERSION ?? '2024-01-01',
  token: process.env.SANITY_API_TOKEN,
  useCdn: false,
})

const nanoid = () => randomBytes(4).toString('hex')

const VALID_STYLES = new Set(['normal', 'h2', 'h3', 'h4', 'blockquote'])

function ensureKeys(body) {
  if (!Array.isArray(body)) return body
  return body.map((block) => {
    const b = { ...block }

    // Fix _type
    if (!b._type || b._type !== 'block') b._type = 'block'

    // Fix style
    let style = b.style ?? 'normal'
    if (style === 'h1') style = 'h2'
    if (!VALID_STYLES.has(style)) style = 'normal'
    b.style = style

    // Fix flat text → children
    let children = b.children
    if (!Array.isArray(children)) {
      children = [{ _type: 'span', text: typeof b.text === 'string' ? b.text : '' }]
      delete b.text
    }

    return {
      ...b,
      _key: b._key || nanoid(),
      children: children.map((child) => ({
        ...child,
        _type: child._type ?? 'span',
        _key: child._key || nanoid(),
      })),
      markDefs: Array.isArray(b.markDefs)
        ? b.markDefs.map((def) => ({ ...def, _key: def._key || nanoid() }))
        : [],
    }
  })
}

const posts = await client.fetch(`*[_type == "blogPost"] { _id, title, body }`)
console.log(`Found ${posts.length} blogPost documents`)

let patched = 0
for (const post of posts) {
  if (!Array.isArray(post.body)) {
    console.log(`  SKIP ${post._id} — body is not an array`)
    continue
  }

  const needsPatch = post.body.some(
    (b) => !b._key ||
      !b._type || b._type !== 'block' ||
      !b.style || b.style === 'h1' || !VALID_STYLES.has(b.style) ||
      !Array.isArray(b.children) ||
      (Array.isArray(b.children) && b.children.some((c) => !c._key || !c._type)) ||
      (Array.isArray(b.markDefs) && b.markDefs.some((d) => !d._key)) ||
      !Array.isArray(b.markDefs)
  )

  if (!needsPatch) {
    console.log(`  OK   "${post.title}"`)
    continue
  }

  const fixedBody = ensureKeys(post.body)
  await client.patch(post._id).set({ body: fixedBody }).commit()
  console.log(`  ✅   "${post.title}" — patched`)
  patched++
}

console.log(`\nDone. Patched ${patched} of ${posts.length} documents.`)
