import { notFound } from 'next/navigation'
import PublicSite from '@/components/public-site'
import { createServerClient } from '@/lib/supabase/server'
import type { Metadata } from 'next'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'About',
  description:
    'Boadel is a specialist wholesale source for pre-owned Samsung smartphones, built around bulk B2B buyers.',
}

/**
 * About page — Server Component.
 *
 * Content can be customised via the `about_page_content` key in the
 * `settings` table. If that key is absent the page falls back to the
 * static AboutPage component content. If the setting exists but is
 * explicitly set to an empty string the page returns 404.
 *
 * Requirements: 5.1
 */
export default async function AboutPageRoute() {
  const supabase = await createServerClient()

  const { data: setting } = await supabase
    .from('settings')
    .select('value_text')
    .eq('key', 'about_page_content')
    .maybeSingle()

  // If the row exists and value_text is explicitly empty, the admin has
  // disabled the page — return 404.
  if (setting && setting.value_text === '') {
    notFound()
  }

  // Pass any custom content override to the component; undefined means
  // it renders its own built-in copy.
  return (
    <PublicSite
      page="about"
      aboutContent={setting?.value_text ?? undefined}
    />
  )
}
