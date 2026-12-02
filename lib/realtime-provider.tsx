'use client'

import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react'
import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js'
import { getSupabaseBrowserClient } from '@/lib/supabase/browser'

interface RealtimeContextValue {
  /** The shared browser Supabase client. Use this to subscribe to Realtime channels. */
  supabase: SupabaseClient
  /**
   * Subscribe to the shared `admin-notifications` channel.
   * Pass a cleanup callback — the channel is unsubscribed automatically
   * when the component that called this unmounts.
   */
  subscribeToAdminChannel: (
    handler: (channel: RealtimeChannel) => void,
    cleanup?: () => void
  ) => void
}

const RealtimeContext = createContext<RealtimeContextValue | null>(null)

export function useRealtime() {
  const ctx = useContext(RealtimeContext)
  if (!ctx) {
    throw new Error('useRealtime must be used inside <RealtimeProvider>')
  }
  return ctx
}

interface Props {
  children: ReactNode
}

/**
 * Client-side context provider that owns a single shared Supabase browser client
 * and a single `admin-notifications` Realtime channel.
 *
 * Mount this once inside `app/admin/layout.tsx` (after the auth gate passes).
 * Any admin component that needs Realtime data calls `useRealtime()`.
 */
export function RealtimeProvider({ children }: Props) {
  const supabase = getSupabaseBrowserClient()
  const channelRef = useRef<RealtimeChannel | null>(null)

  useEffect(() => {
    channelRef.current = supabase.channel('admin-notifications')
    channelRef.current.subscribe()

    return () => {
      channelRef.current?.unsubscribe()
    }
  }, [supabase])

  function subscribeToAdminChannel(
    handler: (channel: RealtimeChannel) => void,
    cleanup?: () => void
  ) {
    if (channelRef.current) {
      handler(channelRef.current)
    }
    // cleanup is called by the consuming component on unmount
    return cleanup
  }

  return (
    <RealtimeContext.Provider value={{ supabase, subscribeToAdminChannel }}>
      {children}
    </RealtimeContext.Provider>
  )
}
