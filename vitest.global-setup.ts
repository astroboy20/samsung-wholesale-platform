/**
 * Global setup: patch zlib to add createZstdDecompress if missing.
 * Node 22 builds without zstd support don't expose createZstdDecompress,
 * which causes undici@8 to crash on import. This polyfill prevents that.
 */
import zlib from 'zlib'

export function setup() {
  if (typeof (zlib as Record<string, unknown>).createZstdDecompress === 'undefined') {
    // Provide a no-op stub so undici can bind to it without throwing
    ;(zlib as Record<string, unknown>).createZstdDecompress = function stubZstd() {
      throw new Error('zstd decompression is not supported in this Node.js build')
    }
  }
}
