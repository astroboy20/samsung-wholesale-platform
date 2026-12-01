'use client'

import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import { motion } from 'framer-motion'
import { FadeUp, StaggerList, StaggerItem } from '@/components/motion'
import { Photo } from '@/components/ui/Photo'
import { SectionHeading } from '@/components/site/SectionHeading'
import { media } from '@/lib/media'

const categories = [
  { title: 'Galaxy S Series',  image: media.products.s24Ultra, alt: 'Samsung Galaxy S24 Ultra', filter: 'S' },
  { title: 'Galaxy A Series',  image: media.products.a54,      alt: 'Samsung Galaxy A54 5G',    filter: 'A' },
  { title: 'Galaxy Z Series',  image: media.products.zFlip5,   alt: 'Samsung Galaxy Z Flip5',   filter: 'Z' },
  { title: 'Galaxy FE Series', image: media.products.s24FE,    alt: 'Samsung Galaxy S24 FE',    filter: 'FE' },
]

export function CategorySection() {
  return (
    <FadeUp className="category-section wrap">
      <SectionHeading title="Browse by series" href="/wholesale-stock" action="All stock" />
      <StaggerList className="category-grid">
        {categories.map(cat => (
          <StaggerItem key={cat.title}>
            <motion.div whileHover={{ y: -3, boxShadow: '0 8px 24px rgba(7,27,70,.1)' }} transition={{ duration: 0.2 }}>
              <Link href={`/wholesale-stock?series=${cat.filter}`} className="category-card">
                <div className="category-photo">
                  <Photo src={cat.image} alt={cat.alt} sizes="(max-width: 760px) 85vw, 24vw" />
                </div>
                <span>{cat.title} <ArrowRight size={13} /></span>
              </Link>
            </motion.div>
          </StaggerItem>
        ))}
      </StaggerList>
    </FadeUp>
  )
}
