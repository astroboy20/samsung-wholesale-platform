import { createServerClient } from '@supabase/ssr'
import { NextRequest, NextResponse } from 'next/server'

/**
 * Middleware helper that reads the session cookie and refreshes tokens.
 * Attach this to Next.js middleware to keep sessions alive across requests.
 *
 * Usage in `middleware.ts`:
 *   export async function middleware(request: NextRequest) {
 *     return withAuth(request)
 *   }
 */
export async function withAuth(request: NextRequest): Promise<NextResponse> {
  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          // Write updated cookies back onto the request so downstream
          // Server Components see the refreshed session.
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          )
          // Recreate the response so we can attach the new cookies.
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  // Calling getUser() triggers a token refresh when the access token
  // is close to expiring. The refreshed tokens are written back via
  // the setAll cookie handler above.
  await supabase.auth.getUser()

  return supabaseResponse
}
