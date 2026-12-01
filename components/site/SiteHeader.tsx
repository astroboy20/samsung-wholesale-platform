'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useState } from 'react'
import { ArrowRight, Menu, X } from 'lucide-react'

export function SiteHeader({ page }: { page: string }) {
  const [open, setOpen] = useState(false)

  const active = (href: string) => {
    if (href === '/wholesale-stock') return page === 'wholesale-stock'
    if (href === '/about')           return page === 'about'
    if (href === '/blog')            return page === 'blog' || page === 'article'
    if (href === '/contact')         return page === 'contact'
    return false
  }

  return (
    <header className="site-header">
      <Link href="/" className="wordmark" aria-label="Boadel home">
        <Image
          src="/logo.png"
          alt="Boadel"
          width={110}
          height={36}
          unoptimized
          style={{ objectFit: 'contain', display: 'block' }}
        />
      </Link>

      <button
        className="mobile-menu"
        aria-label={open ? 'Close menu' : 'Open menu'}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? <X size={20} /> : <Menu size={20} />}
      </button>

      <nav className={open ? 'public-nav nav-open' : 'public-nav'} aria-label="Main navigation">
        <Link onClick={() => setOpen(false)} href="/wholesale-stock" className={active('/wholesale-stock') ? 'nav-active' : ''}>Stock</Link>
        <Link onClick={() => setOpen(false)} href="/about"           className={active('/about')           ? 'nav-active' : ''}>About</Link>
        <Link onClick={() => setOpen(false)} href="/blog"            className={active('/blog')            ? 'nav-active' : ''}>Insights</Link>
        <Link onClick={() => setOpen(false)} href="/contact"         className={active('/contact')         ? 'nav-active' : ''}>Contact</Link>
        <Link onClick={() => setOpen(false)} href="/request-quote" className="button button-small">
          Request a quote <ArrowRight size={14} />
        </Link>
      </nav>
    </header>
  )
}
