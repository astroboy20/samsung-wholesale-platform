import { redirect } from 'next/navigation'
import Image from 'next/image'
import { createServerClient } from '@/lib/supabase/server'
import LoginForm from './LoginForm'

interface Props {
  searchParams: Promise<{ returnTo?: string }>
}

/**
 * Admin login page — Server Component.
 *
 * Lives in the (admin-auth) top-level route group so it has NO parent
 * layout that could redirect unauthenticated users. The URL is still
 * /admin/login.
 *
 * <Toaster> is mounted in app/layout.tsx — no need to repeat it here.
 *
 * Requirements: 14.1, 14.3
 */
export default async function AdminLoginPage({ searchParams }: Props) {
  const { returnTo } = await searchParams

  const supabase = await createServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (user) {
    const { data: adminUser } = await supabase
      .from('admin_users')
      .select('id')
      .eq('auth_id', user.id)
      .eq('is_active', true)
      .single()

    if (adminUser) {
      redirect(returnTo && returnTo.startsWith('/') ? returnTo : '/admin')
    }
  }

  return (
    <div className="admin-login-shell">
      <div className="admin-login-card">
        <div className="admin-login-brand">
          <Image
            src="/logo.png"
            alt="Boadel"
            width={100}
            height={34}
            unoptimized
            style={{ objectFit: 'contain', display: 'block' }}
          />
        </div>

        <div className="admin-login-heading">
          <h1>Sign in</h1>
          <p>Admin access only. Use your Boadel workspace credentials.</p>
        </div>

        <LoginForm returnTo={returnTo} />
      </div>
    </div>
  )
}
