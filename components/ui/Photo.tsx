'use client'

import Image from 'next/image'
import { useState } from 'react'
import { media } from '@/lib/media'

export function Photo({
  src,
  alt,
  className = '',
  priority = false,
  sizes = '100vw',
}: {
  src: string
  alt: string
  className?: string
  priority?: boolean
  sizes?: string
}) {
  const [image, setImage] = useState(src)
  return (
    <Image
      src={image}
      alt={alt}
      fill
      priority={priority}
      loading={priority ? 'eager' : 'lazy'}
      sizes={sizes}
      unoptimized
      className={className}
      onError={() => image !== media.fallback && setImage(media.fallback)}
    />
  )
}
