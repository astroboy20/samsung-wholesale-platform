'use client'

import { motion } from 'framer-motion'
import { ease, fadeUp, slideRight, stagger } from '@/lib/motion-variants'

export { fadeUp, fadeIn, slideRight, stagger, ease } from '@/lib/motion-variants'

// ─── Page transition ───────────────────────────────────────────
export function PageTransition({ children }: { children: React.ReactNode }) {
  return (
    <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease }}>
      {children}
    </motion.div>
  )
}

// ─── Scroll-triggered fade up ──────────────────────────────────
export function FadeUp({ children, delay = 0, className }: { children: React.ReactNode; delay?: number; className?: string }) {
  return (
    <motion.div
      initial="hidden"
      whileInView="show"
      viewport={{ once: true, margin: '-60px' }}
      variants={fadeUp}
      transition={{ duration: 0.55, ease, delay }}
      className={className}
    >
      {children}
    </motion.div>
  )
}

// ─── Stagger container ─────────────────────────────────────────
export function StaggerList({ children, className, delay = 0.07 }: { children: React.ReactNode; className?: string; delay?: number }) {
  return (
    <motion.div
      initial="hidden"
      whileInView="show"
      viewport={{ once: true, margin: '-48px' }}
      variants={stagger(delay)}
      className={className}
    >
      {children}
    </motion.div>
  )
}

// ─── Stagger child ─────────────────────────────────────────────
export function StaggerItem({ children, className }: { children: React.ReactNode; className?: string }) {
  return <motion.div variants={fadeUp} className={className}>{children}</motion.div>
}

// ─── Hero copy (page-load stagger) ────────────────────────────
export function HeroCopy({ children }: { children: React.ReactNode }) {
  return (
    <motion.div initial="hidden" animate="show" variants={stagger(0.09)}>
      {children}
    </motion.div>
  )
}

export function HeroItem({ children, className }: { children: React.ReactNode; className?: string }) {
  return <motion.div variants={fadeUp} className={className}>{children}</motion.div>
}

// ─── Hero image (slide in from right) ─────────────────────────
export function HeroImage({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <motion.div initial="hidden" animate="show" variants={slideRight} className={className}>
      {children}
    </motion.div>
  )
}
