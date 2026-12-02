'use client'

import { ArrowRight, Sparkles } from 'lucide-react'

interface Props {
  title: string
  description: string
}

/**
 * Placeholder rendered in admin route pages whose full Client Component
 * implementation has not yet been built. Matches the placeholder styling
 * already used in AdminWorkspace for unimplemented sections.
 */
export default function SectionPlaceholder({ title, description }: Props) {
  return (
    <div className="section-placeholder">
      <div className="placeholder-icon">
        <Sparkles size={21} />
      </div>
      <span className="eyebrow">WORKSPACE MODULE</span>
      <h2>{title}</h2>
      <p>
        {description} This module is ready for connection to your configured
        business services.
      </p>
      <div className="placeholder-rule" />
      <div className="placeholder-fields">
        <span>SETUP STATUS</span>
        <b>
          <i />
          Configuration needed
        </b>
        <span>CONNECTED SERVICE</span>
        <b>Not connected</b>
        <span>BUSINESS RULES</span>
        <b>Ready to define</b>
      </div>
    </div>
  )
}
