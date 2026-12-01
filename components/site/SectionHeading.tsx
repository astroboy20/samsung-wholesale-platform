import Link from 'next/link'
import { ArrowRight } from 'lucide-react'

export function SectionHeading({
  title,
  href,
  action = 'View all',
}: {
  title: string
  href?: string
  action?: string
}) {
  return (
    <div className="section-heading">
      <h2>{title}</h2>
      {href && (
        <Link className="text-link" href={href}>
          {action} <ArrowRight size={14} />
        </Link>
      )}
    </div>
  )
}
