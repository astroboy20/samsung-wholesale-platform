/**
 * GROQ query definitions for Sanity CMS.
 * All queries target documents in the boadel-blog Sanity project.
 *
 * Use with sanityReadClient for public pages (CDN-cached).
 * Use with sanityClient for admin/writer operations (no CDN).
 */

// ---------------------------------------------------------------------------
// Blog list query
// Returns lightweight card data for all published posts, newest first.
// ---------------------------------------------------------------------------
export const BLOG_LIST_QUERY = `
*[_type == "blogPost" && editorialStatus in ["published", "approved"]] | order(publishedAt desc, _createdAt desc) {
  _id,
  title,
  "slug": slug.current,
  excerpt,
  mainImage {
    asset-> { _id, url },
    alt
  },
  category,
  publishedAt,
  metaTitle,
  metaDescription
}
`

// ---------------------------------------------------------------------------
// Blog post query
// Fetches a single published post by slug, including full body and all fields.
// $slug parameter must be passed at query time.
// ---------------------------------------------------------------------------
export const BLOG_POST_QUERY = `
*[_type == "blogPost" && slug.current == $slug && editorialStatus in ["published", "approved"]][0] {
  _id,
  title,
  "slug": slug.current,
  excerpt,
  body,
  mainImage {
    asset-> { _id, url },
    alt
  },
  category,
  primaryKeyword,
  secondaryKeywords,
  metaTitle,
  metaDescription,
  faqs[] {
    question,
    answer
  },
  sourceReferences[] {
    docId,
    url
  },
  editorialStatus,
  publishedAt,
  lastFactCheckedAt
}
`

// ---------------------------------------------------------------------------
// Content ideas query
// Returns all content idea documents, highest priority first.
// Used by the content engine and admin content pipeline view.
// ---------------------------------------------------------------------------
export const CONTENT_IDEAS_QUERY = `
*[_type == "contentIdea"] | order(priorityScore desc) {
  _id,
  title,
  summary,
  searchIntent,
  targetAudience,
  primaryKeyword,
  secondaryKeywords,
  aeoQuestions,
  articleOutline,
  priorityScore,
  priorityScoreExplanation,
  sourceDocumentIds,
  researchUrls,
  duplicateCheckKey,
  status
}
`
