import { FadeUp } from '@/components/motion'
import { SectionHeading } from '@/components/site/SectionHeading'
import { ProductList } from '@/components/catalogue/ProductList'
import { HeroSection } from '@/components/home/HeroSection'
import { CategorySection } from '@/components/home/CategorySection'
import { ProcessSection } from '@/components/home/ProcessSection'
import { FaqSection } from '@/components/home/FaqSection'
import { CtaSection } from '@/components/home/CtaSection'

export function HomePage() {
  return (
    <>
      <HeroSection />

      <CategorySection />

      <FadeUp className="section wrap">
        <SectionHeading title="Current stock" href="/wholesale-stock" action="View all" />
        <ProductList compact />
      </FadeUp>

      <ProcessSection />

      <FaqSection />

      <CtaSection />
    </>
  )
}
