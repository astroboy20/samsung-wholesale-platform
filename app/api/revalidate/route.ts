import 'server-only'
import { NextRequest, NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'

/**
 * POST /api/revalidate
 *
 * On-demand ISR revalidation endpoint. Called by Supabase Edge Functions
 * (e.g. stock-sync) to invalidate Next.js page caches after data changes.
 *
 * Requires the `x-revalidation-secret` header to match NEXT_REVALIDATION_SECRET.
 *
 * Body: { paths: string[] }
 * Returns: { ok: boolean, revalidated: string[] }
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const secret = request.headers.get('x-revalidation-secret')
  const expectedSecret = process.env.NEXT_REVALIDATION_SECRET

  if (!expectedSecret) {
    return NextResponse.json({ ok: false, error: 'Server misconfiguration' }, { status: 500 })
  }

  if (!secret || secret !== expectedSecret) {
    return NextResponse.json({ ok: false, error: 'Unauthorised' }, { status: 401 })
  }

  let body: { paths?: unknown }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON body' }, { status: 400 })
  }

  if (!Array.isArray(body.paths) || body.paths.some((p) => typeof p !== 'string')) {
    return NextResponse.json(
      { ok: false, error: 'Body must contain a "paths" array of strings' },
      { status: 400 }
    )
  }

  const paths = body.paths as string[]
  const revalidated: string[] = []

  for (const path of paths) {
    revalidatePath(path)
    revalidated.push(path)
  }

  return NextResponse.json({ ok: true, revalidated }, { status: 200 })
}
