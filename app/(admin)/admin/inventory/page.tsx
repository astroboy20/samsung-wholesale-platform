import { createServerClient } from '@/lib/supabase/server'
import InventoryTable from '@/components/admin/InventoryTable'
import type { Device } from '@/lib/admin-data'

/**
 * Inventory management page — Server Component.
 * Fetches non-Archived devices server-side and passes them to the
 * client InventoryTable so the initial render is never empty.
 *
 * Requirements: 1.1, 1.3, 1.7
 */
export default async function InventoryPage() {
  const supabase = createServerClient()

  const { data, error } = await supabase
    .from('devices')
    .select('*')
    .neq('status', 'Archived')
    .order('series')
    .order('model')

  if (error) {
    console.error('[InventoryPage] Supabase error:', error.message)
  }

  const initialDevices: Device[] = (data ?? []) as Device[]

  return <InventoryTable initialDevices={initialDevices} />
}
