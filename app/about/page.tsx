import PublicSite from '@/components/public-site'
import { createServerClient } from '@/lib/supabase/server'
import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'About',
  description:
    'Boadel is a specialist wholesale source for pre-owned Samsung smartphones, built around bulk B2B buyers.',
}

/**
 * About page — Server Component.
 *
 * Renders the static AboutPage content. Optionally pulls a custom HTML
 * override from the `settings` table (key: `about_page_content`) when the
 * database is available — falls back to static content if the query fails
 * or the row doesn't exist.
 *
 * Requirements: 5.1
 */
export default async function AboutPageRoute() {
  let aboutContent: string | undefined

  try {
    const supabase = createServerClient()
    const { data: setting } = await supabase
      .from('settings')
      .select('value_text')
      .eq('key', 'about_page_content')
      .maybeSingle()

    // Only use the override if it's a non-empty string
    if (setting?.value_text) {
      aboutContent = setting.value_text
    }
  } catch {
    // DB not yet available or migration not run — render static content
  }

  return <PublicSite page="about" aboutContent={aboutContent} />
}
