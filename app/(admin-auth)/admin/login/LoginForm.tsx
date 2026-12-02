'use client'

import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { getSupabaseBrowserClient } from '@/lib/supabase/browser'

interface Props {
  returnTo?: string
  initialError?: string
}

export default function LoginForm({ returnTo, initialError }: Props) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [loading, setLoading] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')

  // Fire server-side error (e.g. no_access, session_expired) as a toast
  // on first render so the user knows why they were redirected back.
  useEffect(() => {
    if (initialError) {
      toast.error(initialError)
    }
  }, [initialError])

  const isBusy = loading || isPending

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)

    const supabase = getSupabaseBrowserClient()

    const { data, error: authError } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    })

    if (authError || !data.user) {
      setLoading(false)
      toast.error(authError?.message ?? 'Sign-in failed. Check your credentials.')
      return
    }

    // Don't query admin_users here with the browser/anon client —
    // RLS blocks that read until the JWT is propagated to the server.
    // The layout does the authoritative check and redirects back with
    // ?error=no_access if the user has no admin row.
    toast.success('Signed in — loading workspace…')

    startTransition(() => {
      router.push(returnTo && returnTo.startsWith('/') ? returnTo : '/admin')
      router.refresh()
    })
  }

  return (
    <form className="admin-login-form" onSubmit={handleSubmit} noValidate>
      <div className="form-field">
        <label htmlFor="email">Email address</label>
        <input
          id="email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={isBusy}
          placeholder="you@boadel.com"
        />
      </div>

      <div className="form-field">
        <label htmlFor="password">Password</label>
        <input
          id="password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          disabled={isBusy}
          placeholder="••••••••••••"
        />
      </div>

      <button
        type="submit"
        className="admin-button primary full-width"
        disabled={isBusy || !email || !password}
      >
        {isBusy ? (
          <>
            <Loader2 size={14} className="animate-spin" />
            Signing in…
          </>
        ) : (
          'Sign in'
        )}
      </button>
    </form>
  )
}
