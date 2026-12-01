import type { Variants } from 'framer-motion'

export const ease: [number, number, number, number] = [0.22, 1, 0.36, 1]

export const fadeUp: Variants = {
  hidden: { opacity: 0, y: 24 },
  show:   { opacity: 1, y: 0, transition: { duration: 0.55, ease } },
}

export const fadeIn: Variants = {
  hidden: { opacity: 0 },
  show:   { opacity: 1, transition: { duration: 0.45, ease } },
}

export const slideRight: Variants = {
  hidden: { opacity: 0, x: 28, scale: 0.98 },
  show:   { opacity: 1, x: 0,  scale: 1,   transition: { duration: 0.65, ease } },
}

export const stagger = (delay = 0.08) => ({
  hidden: {},
  show:   { transition: { staggerChildren: delay } },
})
