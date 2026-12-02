import { redirect } from 'next/navigation'
import { headers } from 'next/headers'
import type { ReactNode } from 'react'
import { createServerClient } from '@/lib/supabase/server'
import { RealtimeProvider } from '@/lib/realtime-provider'
import { Toaster } from '@/components/ui/sonner'
import AdminWorkspace from '@/components/admin-workspace'

interface Props {
  children: ReactNode
}

/**
 * Admin layout — Server Component auth gate.
 *
 * Lives in the (admin) top-level route group. The /admin/login page lives
 * in the sibling (admin-auth) group and has no layout, so it is NEVER
 * processed by this file.
 *
 * Requirements: 14.3
 */
export default async function AdminLayout({ children }: Props) {
  const supabase = await createServerClient()

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()

  if (authError || !user) {
    redirect('/admin/login')
  }

  const { data: adminUser } = await supabase
    .from('admin_users')
    .select('id, role, full_name')
    .eq('auth_id', user!.id)
    .eq('is_active', true)
    .single()

  if (!adminUser) {
    await supabase.auth.signOut()
    redirect('/admin/login')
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
