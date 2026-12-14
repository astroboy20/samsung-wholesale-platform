import { type NextRequest, NextResponse } from 'next/server'

/**
 * Inject the real request pathname as a request header so that the
 * admin layout (a Server Component) can derive which section is active
 * without relying on the unreliable x-invoke-path header.
 */
export function middleware(request: NextRequest) {
  const response = NextResponse.next()
  response.headers.set('x-pathname', request.nextUrl.pathname)
  return response
}

export const config = {
  matcher: ['/admin/:path*'],
}
