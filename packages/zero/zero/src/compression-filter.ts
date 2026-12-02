// ─── compression-filter.ts ─────────────────────────────────────────────────
//
// Internal: the content-type filter `compressionMiddleware` applies. Split
// out of the public entry `compression.ts`, which imports from here, so these
// helpers are not public API; their unit tests reach them through
// `@pyreon/zero/internal-server`.

const COMPRESSIBLE_TYPES = [
  'text/',
  'application/json',
  'application/javascript',
  'application/xml',
  'application/xhtml+xml',
  'application/x-javascript',
  'application/ecmascript',
  'application/wasm',
  'image/svg+xml',
]

/** Structured-syntax suffixes of text formats (`application/ld+json`, `application/rss+xml`). */
const COMPRESSIBLE_SUFFIX = /\+(?:json|xml)(?:\s*;|\s*$)/i

/**
 * Check if a content type is compressible.
 *
 * @internal exported for testing
 */
export function isCompressible(contentType: string): boolean {
  const type = contentType.toLowerCase()
  return COMPRESSIBLE_TYPES.some((t) => type.includes(t)) || COMPRESSIBLE_SUFFIX.test(type)
}
