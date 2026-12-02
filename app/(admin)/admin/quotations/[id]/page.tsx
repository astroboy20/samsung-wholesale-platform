import { notFound } from 'next/navigation'
import QuotationEditor from '@/components/admin/QuotationEditor'

/**
 * Quotation detail / editor page — Server Component shell.
 * Renders the QuotationEditor client component for the given quotation ID.
 * Requirements: 7.1 – 7.5
 */

interface PageProps {
  params: Promise<{ id: string }>
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default async function QuotationDetailPage({ params }: PageProps) {
  const { id } = await params

  if (!UUID_RE.test(id)) {
    notFound()
  }

  return <QuotationEditor quotationId={id} />
}
