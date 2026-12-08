/**
 * TypeScript types for documents returned by Sanity GROQ queries.
 * These reflect the shape returned by BLOG_LIST_QUERY and BLOG_POST_QUERY
 * in lib/sanity/queries.ts.
 */

export interface SanityImageAsset {
  _id: string
  url: string
}

export interface SanityImage {
  asset: SanityImageAsset | null
  alt: string | null
}

/** Shape returned by BLOG_LIST_QUERY */
export interface SanityBlogListItem {
  _id: string
  title: string
  slug: string // already resolved to slug.current by the query
  excerpt: string | null
  mainImage: SanityImage | null
  category: string | null
  publishedAt: string | null
  metaTitle: string | null
  metaDescription: string | null
}

export interface SanityFaq {
  question: string
  answer: string
}

export interface SanitySourceReference {
  docId: string | null
  url: string | null
}

/** Shape returned by BLOG_POST_QUERY */
export interface SanityBlogPost extends SanityBlogListItem {
  // Portable Text body — an array of Sanity block objects
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any[] | null
  primaryKeyword: string | null
  secondaryKeywords: string[] | null
  faqs: SanityFaq[] | null
  sourceReferences: SanitySourceReference[] | null
  editorialStatus: string | null
  lastFactCheckedAt: string | null
}
