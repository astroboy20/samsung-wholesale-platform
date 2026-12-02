import { createServerClient } from '@/lib/supabase/server'
import { RichTextPage } from '@/components/pages/RichTextPage'
import type { Metadata } from 'next'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Terms of Service',
  description: 'Terms and conditions governing the use of Boadel Mobile Wholesale services.',
}

const PLACEHOLDER = `
<h2>Terms of Service</h2>
<p>This page is being updated. Please check back soon or contact us at
<a href="mailto:hello@boadel.com">hello@boadel.com</a> with any questions.</p>
`

/**
 * Terms of Service page — Server Component.
 *
 * Content is sourced from settings key 'terms_of_service_content'.
 * Falls back to a brief placeholder when the row is absent or empty,
 * so the page always renders rather than returning 404.
 *
 * Requirements: 5.4
 */
export default async function TermsOfServicePage() {
  const supabase = await createServerClient()

  const { data: setting } = await supabase
    .from('settings')
    .select('value_text')
    .eq('key', 'terms_of_service_content')
    .maybeSingle()

  const content = setting?.value_text?.trim() || PLACEHOLDER

  return <RichTextPage title="Terms of Service" content={content} />
}
