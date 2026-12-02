import { redirect } from 'next/navigation'
import Image from 'next/image'
import { createAnonServerClient } from '@/lib/supabase/server'
import LoginForm from './LoginForm'

interface Props {
  searchParams: Promise<{ returnTo?: string; error?: string }>
}

const errorMessages: Record<string, string> = {
  no_access:       'Your account does not have admin access.',
  session_expired: 'Your session has expired. Please sign in again.',
}

export default async function AdminLoginPage({ searchParams }: Props) {
  const { returnTo, error } = await searchParams

  const supabase = await createAnonServerClient()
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

  const errorMessage = error ? (errorMessages[error] ?? 'Something went wrong. Please try again.') : undefined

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

        <LoginForm returnTo={returnTo} initialError={errorMessage} />
      </div>
    </div>
  )
}
