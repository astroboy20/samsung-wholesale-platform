import { SiteHeader } from '@/components/site/SiteHeader'
import { SiteFooter } from '@/components/site/SiteFooter'
import { PageTransition, FadeUp } from '@/components/motion'

/**
 * Generic rich-text page layout used by Privacy Policy and Terms of Service.
 * Renders admin-managed HTML content from the `settings` table.
 *
 * Content is stored as HTML in settings.value_text. To switch to Markdown,
 * replace dangerouslySetInnerHTML with a renderer like `react-markdown`.
 */
export function RichTextPage({
  title,
  content,
}: {
  title: string
  content: string
}) {
  return (
    <div className="public-shell">
      <SiteHeader page="legal" />
      <PageTransition>
        <main className="inner-page wrap legal-page">
          <FadeUp>
            <h1 className="legal-title">{title}</h1>
          </FadeUp>
          <FadeUp>
            <div
              className="rich-text-content"
              dangerouslySetInnerHTML={{ __html: content }}
            />
          </FadeUp>
        </main>
      </PageTransition>
      <SiteFooter />
    </div>
  )
}
