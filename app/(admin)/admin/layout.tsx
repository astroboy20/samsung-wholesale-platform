import { redirect } from 'next/navigation'
import { headers } from 'next/headers'
import type { ReactNode } from 'react'
import { createServerClient, createAnonServerClient } from '@/lib/supabase/server'
import { RealtimeProvider } from '@/lib/realtime-provider'
import { Toaster } from '@/components/ui/sonner'
import AdminWorkspace from '@/components/admin-workspace'

interface Props {
  children: ReactNode
}

export default async function AdminLayout({ children }: Props) {
  // Use the anon client to read the session from the cookie.
  // The service role key does not validate user sessions.
  const anonClient = await createAnonServerClient()

  const {
    data: { user },
    error: authError,
  } = await anonClient.auth.getUser()

  if (authError || !user) {
    redirect('/admin/login?error=session_expired')
  }

  // Use the service role client to query admin_users — bypasses RLS so the
  // check is authoritative regardless of the user's role.
  const serviceClient = await createServerClient()

  const { data: adminUser } = await serviceClient
    .from('admin_users')
    .select('id, role, full_name')
    .eq('auth_id', user!.id)
    .eq('is_active', true)
    .single()

  if (!adminUser) {
    await anonClient.auth.signOut()
    redirect('/admin/login?error=no_access')
  }

  const headersList = await headers()
  const pathname = headersList.get('x-invoke-path') ?? ''
  const section = pathname.replace(/^\/admin\/?/, '')

  return (
    <RealtimeProvider>
      <AdminWorkspace section={section}>
        {children}
      </AdminWorkspace>
      <Toaster position="bottom-right" richColors />
    </RealtimeProvider>
  )
}
