import path from 'node:path'
import { fileURLToPath } from 'node:url'

/** @type {import('next').NextConfig} */
const nextConfig = {
  turbopack: {
    // Pin the Turbopack root to this project directory. Without this,
    // Turbopack walks up and adopts C:\Users\dell\Desktop as the root
    // because of the stray package-lock.json sitting there, which breaks
    // the sandboxed PostCSS loader subprocess for app/globals.css.
    root: path.dirname(fileURLToPath(import.meta.url)),
  },
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    unoptimized: true,
    remotePatterns: [
      { protocol: 'https', hostname: 'images.samsung.com', pathname: '/is/image/**' },
      { protocol: 'https', hostname: 'api.samsungmobilepress.com', pathname: '/api/v1/file/**' },
      { protocol: 'https', hostname: 'images.unsplash.com', pathname: '/**' },
      { protocol: 'https', hostname: 'fdn2.gsmarena.com', pathname: '/vv/bigpic/**' },
    ],
  },
  async headers() {
    return [{
      source: '/(.*)',
      headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'Strict-Transport-Security', value: 'max-age=63072000' },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
      ],
    }]
  },
}

export default nextConfig
