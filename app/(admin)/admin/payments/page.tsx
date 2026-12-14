import PaymentsTable from '@/components/admin/PaymentsTable'

/**
 * Payments page — Server Component shell.
 * Renders the PaymentsTable client component which pulls live order
 * and payment data from Supabase.
 * Requirements: 8.7
 */
export default function PaymentsPage() {
  return <PaymentsTable />
}
