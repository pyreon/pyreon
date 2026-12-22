/**
 * Content Security Policy middleware.
 *
 * Generates a CSP header from a typed configuration object.
 * Supports all CSP directives, nonces for inline scripts,
 * and report-only mode for testing.
 *
 * @example
 * ```ts
 * import { cspMiddleware } from "@pyreon/zero/csp"
 *
 * const csp = cspMiddleware({
 *   directives: {
 *     defaultSrc: ["'self'"],
 *     scriptSrc: ["'self'", "'nonce'"],
 *     styleSrc: ["'self'", "'unsafe-inline'"],
 *     imgSrc: ["'self'", "data:", "https:"],
 *     connectSrc: ["'self'", "https://api.example.com"],
 *   },
 *   reportOnly: false,
 * })
 * ```
 */
import type { Middleware, MiddlewareContext } from '@pyreon/server'
import { useRequestLocals } from '@pyreon/server'

/**
 * Read the current CSP nonce in a component.
 *
 * SSR: reads from per-request `ctx.locals.cspNonce` via Pyreon's context
 * system — fully isolated between concurrent requests via AsyncLocalStorage.
 *
 * Returns `''` outside an active request context (client-side after
 * hydration, dev preview, or any render path that bypassed the CSP
 * middleware). Nonces are SSR-only by design: a client-side nonce
 * mirrored from the last SSR request is a cross-request bleed waiting
 * to happen, and a build-time-baked nonce would defeat the entire CSP
 * mechanism. If you need a script-tag nonce, render the script during
 * SSR through `useNonce()` so the value the browser sees IS the value
 * the response's `Content-Security-Policy` header authorized.
 *
 * @example
 * ```tsx
 * import { useNonce } from "@pyreon/zero/csp"
 *
 * function InlineScript() {
 *   const nonce = useNonce()
 *   return <script nonce={nonce}>console.log("safe")</script>
 * }
 * ```
 */
export function useNonce(): string {
  const locals = useRequestLocals()
  if (locals.cspNonce) return locals.cspNonce as string
  return ''
}

export interface CspDirectives {
  defaultSrc?: string[]
  scriptSrc?: string[]
  styleSrc?: string[]
  imgSrc?: string[]
  fontSrc?: string[]
  connectSrc?: string[]
  mediaSrc?: string[]
  objectSrc?: string[]
  frameSrc?: string[]
  childSrc?: string[]
  workerSrc?: string[]
  frameAncestors?: string[]
  formAction?: string[]
  baseUri?: string[]
  manifestSrc?: string[]
  /** Reporting endpoint URL. */
  reportUri?: string
  /** Reporting endpoint name (CSP Level 3). */
  reportTo?: string
  /** Upgrade insecure requests. */
  upgradeInsecureRequests?: boolean
  /** Block all mixed content. */
  blockAllMixedContent?: boolean
}

export interface CspConfig {
  /** CSP directives. */
  directives: CspDirectives
  /**
   * Report-only mode — logs violations without blocking.
   * Uses Content-Security-Policy-Report-Only header instead.
   * Default: false
   */
  reportOnly?: boolean
}

const DIRECTIVE_MAP: Record<string, string> = {
  defaultSrc: 'default-src',
  scriptSrc: 'script-src',
  styleSrc: 'style-src',
  imgSrc: 'img-src',
  fontSrc: 'font-src',
  connectSrc: 'connect-src',
  mediaSrc: 'media-src',
  objectSrc: 'object-src',
  frameSrc: 'frame-src',
  childSrc: 'child-src',
  workerSrc: 'worker-src',
  frameAncestors: 'frame-ancestors',
  formAction: 'form-action',
  baseUri: 'base-uri',
  manifestSrc: 'manifest-src',
  reportUri: 'report-uri',
  reportTo: 'report-to',
}

/**
 * Build a CSP header string from directives — the value `cspMiddleware`
 * sets, for a hand-written server or a static host's header config.
 */
export function buildCspHeader(directives: CspDirectives, nonce?: string): string {
  const parts: string[] = []

  for (const [key, cssProp] of Object.entries(DIRECTIVE_MAP)) {
    const value = (directives as Record<string, unknown>)[key]
    if (!value) continue

    if (Array.isArray(value)) {
      // Replace "'nonce'" placeholder with actual nonce
      const resolved = nonce
        ? value.map((v: string) => (v === "'nonce'" ? `'nonce-${nonce}'` : v))
        : value.filter((v: string) => v !== "'nonce'")
      parts.push(`${cssProp} ${resolved.join(' ')}`)
    } else if (typeof value === 'string') {
      parts.push(`${cssProp} ${value}`)
    }
  }

  if (directives.upgradeInsecureRequests) {
    parts.push('upgrade-insecure-requests')
  }
  if (directives.blockAllMixedContent) {
    parts.push('block-all-mixed-content')
  }

  return parts.join('; ')
}

/**
 * Compute the CSP `script-src` source expression (`'sha256-<base64>'`) for an
 * inline script's CONTENT — the strict-CSP alternative to `'unsafe-inline'`
 * that works for STATIC HTML too (SSG can't thread per-request nonces; a
 * baked nonce defeats CSP entirely).
 *
 * Use for parametrized inline scripts whose content varies with options —
 * e.g. `@pyreon/ui-core`'s `cssVariablesPrePaintScript(opts)`:
 *
 * ```ts
 * const script = cssVariablesPrePaintScript({ storageKey: 'my-theme' })
 * const hash = await cspHashForInlineScript(script)
 * cspMiddleware({ directives: { scriptSrc: ["'self'", hash] } })
 * ```
 *
 * (For zero's own fixed `themeScript`, use the precomputed
 * `themeScriptCspHash` constant — no async needed.)
 *
 * Async because it uses Web Crypto (`crypto.subtle.digest`) — available in
 * Node 18+, Bun, Deno, browsers, and edge workers with no `node:` import,
 * keeping this module client-safe. The hash covers the script CONTENT only
 * (never the `<script>` tag), exactly what the CSP spec hashes.
 */
export async function cspHashForInlineScript(script: string): Promise<string> {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error(
      '[Pyreon] cspHashForInlineScript requires the Web Crypto API (`crypto.subtle`). ' +
        'Ensure Node 18+, Bun, Deno, an edge runtime, or a browser environment.',
    )
  }
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(script))
  let binary = ''
  for (const byte of new Uint8Array(digest)) binary += String.fromCharCode(byte)
  return `'sha256-${btoa(binary)}'`
}

/**
 * Generate a cryptographically-random nonce string (base64, 16 bytes).
 *
 * Throws when `crypto.getRandomValues` is unavailable. CSP nonces protect
 * against XSS by gating inline script execution; a predictable nonce
 * (`Math.random` ~31 bits of entropy) bypasses CSP entirely. Silent
 * degradation here was a security anti-pattern — we surface the
 * misconfiguration loudly instead.
 *
 * Realistic deployments always have `crypto.getRandomValues`: Node 18+,
 * Bun, Deno, browsers, edge workers (Cloudflare/Vercel/Netlify), and
 * vitest/happy-dom all expose it via `globalThis.crypto`. If you hit
 * this throw, your environment is unusual — fix the env, don't downgrade
 * the security primitive.
 */
function generateNonce(): string {
  if (typeof crypto === 'undefined' || !crypto.getRandomValues) {
    throw new Error(
      '[Pyreon] CSP nonce generation requires `crypto.getRandomValues` (Web Crypto API). ' +
        'No secure RNG is available in this environment. CSP nonces must be cryptographically ' +
        'random — falling back to `Math.random` would silently weaken XSS protection. ' +
        'Ensure Node 18+, Bun, Deno, an edge runtime, or a browser environment.',
    )
  }
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  // Convert to base64 using btoa
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return typeof btoa === 'function'
    ? btoa(binary)
    : Buffer.from(bytes).toString('base64')
}

/**
 * CSP middleware — sets Content-Security-Policy header.
 *
 * When directives contain `"'nonce'"`, a fresh nonce is generated per-request
 * and attached to `ctx.locals.cspNonce` for use in inline script tags.
 *
 * @example
 * ```ts
 * // Apply to all routes: src/entry-server.ts
 * export default createServer({
 *   routes,
 *   middleware: [
 *     cspMiddleware({
 *       directives: {
 *         defaultSrc: ["'self'"],
 *         scriptSrc: ["'self'", "'nonce'"],
 *         styleSrc: ["'self'", "'unsafe-inline'"],
 *         imgSrc: ["'self'", "data:", "https:"],
 *       },
 *     }),
 *   ],
 * })
 * ```
 */
export function cspMiddleware(config: CspConfig): Middleware {
  const headerName = config.reportOnly
    ? 'Content-Security-Policy-Report-Only'
    : 'Content-Security-Policy'

  // Check if nonce is needed
  const needsNonce = Object.values(config.directives).some(
    (v) => Array.isArray(v) && v.includes("'nonce'"),
  )

  // Pre-build header for static case (no nonce)
  const staticHeader = needsNonce ? null : buildCspHeader(config.directives)

  return (ctx: MiddlewareContext) => {
    if (staticHeader) {
      ctx.headers.set(headerName, staticHeader)
    } else {
      const nonce = generateNonce()
      ;(ctx.locals as Record<string, unknown>).cspNonce = nonce
      ctx.headers.set(headerName, buildCspHeader(config.directives, nonce))
    }
  }
}
