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
  const serviceClient = createServerClient()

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
  const pathname = headersList.get('x-pathname') ?? ''
  const section = pathname.replace(/^\/admin\/?/, '')

  // Derive initials and display name from the admin record
  const fullName = (adminUser.full_name as string | null) ?? 'Admin'
  const initials = fullName
    .split(' ')
    .filter(Boolean)
    .map((w: string) => w[0].toUpperCase())
    .slice(0, 2)
    .join('')

  return (
    <RealtimeProvider>
      <AdminWorkspace section={section} adminName={fullName} adminInitials={initials} adminRole={adminUser.role as string}>
        {children}
      </AdminWorkspace>
      <Toaster position="bottom-right" richColors />
    </RealtimeProvider>
  )
}
