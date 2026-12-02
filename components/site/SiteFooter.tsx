import Image from 'next/image'
import Link from 'next/link'

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="footer-inner wrap">
        <div className="footer-brand">
          <Link href="/" aria-label="Boadel home">
            <Image
              src="/logo.png"
              alt="Boadel"
              width={96}
              height={30}
              unoptimized
              style={{ objectFit: 'contain', display: 'block' }}
            />
          </Link>
          <p>Pre-owned Samsung,<br />wholesale for the trade.</p>
        </div>

        <nav className="footer-links" aria-label="Footer navigation">
          <div>
            <strong>Catalogue</strong>
            <Link href="/wholesale-stock">Stock</Link>
            <Link href="/request-quote">Request a quote</Link>
          </div>
          <div>
            <strong>Company</strong>
            <Link href="/about">About</Link>
            <Link href="/contact">Contact</Link>
          </div>
          <div>
            <strong>Resources</strong>
            <Link href="/blog">Insights</Link>
            <Link href="/privacy-policy">Privacy policy</Link>
            <Link href="/terms-of-service">Terms</Link>
          </div>
        </nav>
      </div>

      <div className="footer-bottom wrap">
        <span>© 2026 Boadel</span>
      </div>
    </footer>
  )
}
