/**
 * Content types the generated standalone runners (node, deno) serve static
 * files with. Emitted INTO the runner source, so there is one table for both.
 * Keys are lower case, and the runners look an extension up in lower case
 * (`/logo.PNG`). Bun types a file itself, by the same rule.
 *
 * Covers what lands in a client build: Vite's hashed output, and whatever the
 * user puts in `public/`. A `public/robots.txt` or `sitemap.xml` used to be
 * served as `application/octet-stream` (browsers download it; some crawlers
 * refuse it) because the table knew only the hashed-asset types.
 */
export const STATIC_MIME_TYPES: Readonly<Record<string, string>> = Object.freeze({
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.mjs': 'application/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.map': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.wasm': 'application/wasm',
  '.pdf': 'application/pdf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
})

/**
 * How long a client may keep a static file, emitted into every standalone
 * runner (node, bun, deno) as `__pyreonCacheControl(path)`.
 *
 * Immutable ONLY under `assetPrefix` (`/<assetsDir>/`), where Vite puts its
 * content-hashed files. A rule by extension would keep a file with a fixed name
 * (`public/config.js`) for a year. HTML changes with every content edit, and a
 * service worker and a web manifest are how a PWA learns of an update: those
 * always revalidate.
 */
export function cacheControlRuntime(assetPrefix: string): string {
  return `function __pyreonCacheControl(path) {
  if (path.startsWith(${JSON.stringify(assetPrefix)})) return "public, max-age=31536000, immutable"
  return /\\.(?:html|webmanifest)$|\\/sw\\.js$/i.test(path) ? "public, max-age=0, must-revalidate" : "public, max-age=3600"
}
`
}
