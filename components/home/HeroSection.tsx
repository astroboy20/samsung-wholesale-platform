'use client'

import Link from 'next/link'
import { ArrowRight, ArrowDownRight } from 'lucide-react'
import { FadeUp, HeroCopy, HeroItem, HeroImage } from '@/components/motion'
import { Photo } from '@/components/ui/Photo'
import { media } from '@/lib/media'

export function HeroSection() {
  return (
    <section className="hero wrap">
      <HeroCopy>
        <HeroItem><h1>Pre-owned Samsung,<br /><em>supplied in bulk.</em></h1></HeroItem>
        <HeroItem><p className="hero-lede">Wholesale stock for businesses. Explore available models and request pricing.</p></HeroItem>
        <HeroItem>
          <div className="hero-actions">
            <Link href="/request-quote" className="button">Request a quote <ArrowRight size={15} /></Link>
            <Link href="/wholesale-stock" className="button button-quiet">Browse stock <ArrowDownRight size={15} /></Link>
          </div>
        </HeroItem>
      </HeroCopy>
      <HeroImage className="hero-image">
        <Photo src={media.products.s24Ultra} alt="Samsung Galaxy S24 Ultra" priority sizes="(max-width: 800px) 100vw, 55vw" />
        <FadeUp delay={0.5} className="hero-image-inset">
          <Photo src={media.products.s23} alt="Samsung Galaxy S23" sizes="150px" />
        </FadeUp>
      </HeroImage>
    </section>
  )
}
