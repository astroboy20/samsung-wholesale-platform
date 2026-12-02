import { createServerClient } from '@/lib/supabase/server'
import { RichTextPage } from '@/components/pages/RichTextPage'
import type { Metadata } from 'next'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Privacy Policy',
  description: 'How Boadel Mobile Wholesale collects, uses, and protects your data.',
}

const PLACEHOLDER = `
<h2>Privacy Policy</h2>
<p>This page is being updated. Please check back soon or contact us at
<a href="mailto:hello@boadel.com">hello@boadel.com</a> with any questions.</p>
`

/**
 * Privacy Policy page — Server Component.
 *
 * Content is sourced from settings key 'privacy_policy_content'.
 * Falls back to a brief placeholder when the row is absent or empty,
 * so the page always renders rather than returning 404.
 *
 * Requirements: 5.4
 */
export default async function PrivacyPolicyPage() {
  const supabase = await createServerClient()

  const { data: setting } = await supabase
    .from('settings')
    .select('value_text')
    .eq('key', 'privacy_policy_content')
    .maybeSingle()

  const content = setting?.value_text?.trim() || PLACEHOLDER

  return <RichTextPage title="Privacy Policy" content={content} />
}
