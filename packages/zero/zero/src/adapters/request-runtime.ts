/**
 * Request-target handling shared by every runner that turns a raw HTTP
 * request line into a URL: the node runner (`adapters/node.ts`), the deno /
 * bun static file servers, and zero's dev middleware (`vite-plugin.ts`).
 *
 * ## The contract
 *
 * The ORIGIN of a request comes from the transport and the `Host` header
 * (or trusted config); the request-target only ever contributes a PATH and a
 * QUERY. A request-target is NEVER resolved as a URL relative to a base:
 * `new URL(req.url, origin)` treats `//attacker.example/x` (and `/\attacker…`)
 * as a scheme-relative URL and `http://attacker.example/x` as an absolute
 * one, so the client picks the URL's origin. Server actions compare the
 * browser's `Origin` header against that origin (the CSRF baseline), so a
 * client-chosen origin turned the check into "Origin equals itself".
 *
 * How a request PATH becomes a client file is `adapters/static-path.ts`.
 */

/**
 * The request URL for a raw request-target, with the origin taken ONLY from
 * `origin` (`<proto>://<host>`). An origin-form target (`/path?q`) is appended
 * as-is (a leading `//` stays part of the PATH); an absolute-form target
 * (`http://host/path`) contributes only its path and query; anything else
 * (`*`, garbage) maps to `/`. Returns `null` when no valid URL results
 * (a malformed `Host`), which callers answer with 400.
 */
export function requestUrlFromTarget(target: string | undefined, origin: string): URL | null {
  let t = target || '/'
  if (t.charCodeAt(0) !== 47) {
    if (/^[a-z][a-z\d+.-]*:/i.test(t)) {
      try {
        const abs = new URL(t)
        t = abs.pathname.charCodeAt(0) === 47 ? abs.pathname + abs.search : '/'
      } catch {
        t = '/'
      }
    } else {
      t = '/'
    }
  }
  // The authority is the `Host` header: one carrying `/`, `?`, `#`, `@`, `\`
  // or whitespace would re-shape the URL (a path or userinfo in the origin).
  if (/[/?#@\\\s]/.test(origin.slice(origin.indexOf('//') + 2))) return null
  try {
    const url = new URL(origin + t)
    return url.origin === new URL(origin).origin ? url : null
  } catch {
    return null
  }
}

/**
 * Whether `method` is one a web `Request` cannot represent (`CONNECT`,
 * `TRACE`, `TRACK`: the constructor throws). A server that turns requests into
 * `Request`s answers them 501 Not Implemented itself.
 */
export function isUnsupportedMethod(method: string | undefined): boolean {
  return /^(?:CONNECT|TRACE|TRACK)$/i.test(method ?? '')
}

/**
 * The deployment's public origin from the `ORIGIN` environment variable
 * (`https://example.com`), or `null` when it is unset or empty.
 *
 * Without it a self-hosted runner takes the origin from the `Host` header,
 * which any client chooses. Everything server-side that resolves against the
 * request origin then follows the client: a relative `fetch('/api/x')` during
 * SSR (`@pyreon/http`'s `runWithRequest`), a loader that builds
 * `new URL('/api', ctx.url)`, the server-action CSRF baseline. `Host:
 * 127.0.0.1:6379` turned such a fetch into a request to an internal service,
 * rendered back to the caller (and, under ISR, cached for everyone). With
 * `ORIGIN` set, the `Host` header (and `X-Forwarded-Proto`) no longer
 * contribute to the request URL at all.
 *
 * A value that is not an absolute http(s) URL throws at startup: a typo
 * must not silently fall back to trusting `Host`.
 */
export function fixedOriginFromEnv(value: string | undefined): string | null {
  const v = value === undefined ? '' : value.trim()
  if (v === '') return null
  let url: URL | null = null
  try {
    url = new URL(v)
  } catch {
    url = null
  }
  if (url === null || (url.protocol !== 'http:' && url.protocol !== 'https:') || url.origin === 'null') {
    throw new Error(
      `[Pyreon] ORIGIN must be an absolute http(s) URL such as "https://example.com", got ${JSON.stringify(value)}. Fix or unset it.`,
    )
  }
  return url.origin
}

/**
 * Plain-JavaScript copies of {@link requestUrlFromTarget},
 * {@link isUnsupportedMethod} and {@link fixedOriginFromEnv} for the emitted
 * runners (they are generated source, not bundled). Kept equivalent by a differential test that
 * evaluates this string against the TypeScript functions.
 */
export const REQUEST_RUNTIME = `function __pyreonRequestUrl(target, origin) {
  let t = target || "/"
  if (t.charCodeAt(0) !== 47) {
    if (/^[a-z][a-z\\d+.-]*:/i.test(t)) {
      try {
        const abs = new URL(t)
        t = abs.pathname.charCodeAt(0) === 47 ? abs.pathname + abs.search : '/'
      } catch {
        t = "/"
      }
    } else {
      t = "/"
    }
  }
  if (/[/?#@\\\\\\s]/.test(origin.slice(origin.indexOf("//") + 2))) return null
  try {
    const url = new URL(origin + t)
    return url.origin === new URL(origin).origin ? url : null
  } catch {
    return null
  }
}

function __pyreonUnsupportedMethod(method) {
  return /^(?:CONNECT|TRACE|TRACK)$/i.test(method ?? "")
}

function __pyreonFixedOrigin(value) {
  const v = value === undefined || value === null ? "" : String(value).trim()
  if (v === "") return null
  let url = null
  try {
    url = new URL(v)
  } catch {
    url = null
  }
  if (url === null || (url.protocol !== "http:" && url.protocol !== "https:") || url.origin === "null") {
    throw new Error(
      "[Pyreon] ORIGIN must be an absolute http(s) URL such as \\"https://example.com\\", got " + JSON.stringify(value) + ". Fix or unset it.",
    )
  }
  return url.origin
}
`
