'use client'

import { useEffect } from 'react'
import { toast } from 'sonner'
import { getSupabaseBrowserClient } from '@/lib/supabase/browser'

/**
 * Side-effect-only component that subscribes to the `admin-notifications`
 * Supabase Realtime channel and fires toast notifications for key business
 * events. Renders nothing (returns null).
 *
 * Requirements: 16.1
 */
export default function RealtimeToast() {
  useEffect(() => {
    const supabase = getSupabaseBrowserClient()

    const channel = supabase
      .channel('admin-notifications')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'enquiries' },
        (payload) => {
          const { full_name, business_name } = payload.new as {
            full_name?: string
            business_name?: string
          }
          toast(`New enquiry received — ${full_name ?? 'Unknown'} from ${business_name ?? 'Unknown'}`, {
            duration: 2800,
          })
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'devices' },
        (payload) => {
          const updated = payload.new as {
            status?: string
            model?: string
            storage_capacity?: string
          }
          if (updated.status === 'Low Stock') {
            toast(
              `Low stock alert — ${updated.model ?? 'Unknown'} · ${updated.storage_capacity ?? 'Unknown'} is running low`,
              { duration: 2800 }
            )
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'workflow_runs' },
        (payload) => {
          const updated = payload.new as { status?: string }
          if (updated.status === 'Failed') {
            toast.error('Workflow failed — check the Automation centre', {
              duration: 2800,
            })
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'quotations' },
        (payload) => {
          const updated = payload.new as { status?: string; reference?: string }
          if (updated.status === 'Accepted') {
            toast(
              `Quotation accepted — ${updated.reference ?? 'Unknown'} has been accepted by the buyer`,
              { duration: 2800 }
            )
          }
        }
      )
      .on(
        'broadcast',
        { event: 'quality_failed' },
        (payload) => {
          const { title } = (payload as { payload?: { title?: string } }).payload ?? {}
          toast(
            `Content needs attention — "${title ?? 'An article'}" failed quality checks`,
            { duration: 2800, icon: '⚠️' }
          )
        }
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [])

  return null
}
