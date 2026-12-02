import { notFound } from 'next/navigation'

export const dynamic = 'force-dynamic'

/**
 * Catch-all slug route.
 * All known routes have dedicated files — this just catches anything unknown
 * and returns 404 rather than a blank page.
 */
export default function CatchAllPage() {
  notFound()
}
