'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { getSupabaseBrowserClient } from '@/lib/supabase/browser'

interface Props {
  returnTo?: string
}

export default function LoginForm({ returnTo }: Props) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()

    const supabase = getSupabaseBrowserClient()

    const { data, error: authError } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    })

    if (authError || !data.user) {
      toast.error(authError?.message ?? 'Sign-in failed. Check your credentials.')
      return
    }

    // Don't query admin_users here with the browser/anon client —
    // RLS blocks that read until the JWT is propagated, causing a false
    // "no admin access" error. The server-side layout does the authoritative
    // admin_users check with the service role key after navigation.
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
          disabled={isPending}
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
          disabled={isPending}
          placeholder="••••••••••••"
        />
      </div>

      <button
        type="submit"
        className="admin-button primary full-width"
        disabled={isPending || !email || !password}
      >
        {isPending ? (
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
