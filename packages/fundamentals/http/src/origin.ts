/**
 * The one origin comparison: may a credential issued for `b` travel to `a`?
 *
 * Both URLs are resolved the way `fetch` resolves them and only the resolved
 * origins are compared, never the text: a URL that reads like a path can name
 * another host.
 */

import { getAmbientRequest } from './request-context'

/** Stands in for "our own origin" where there is none, so two paths still compare equal. */
const PLACEHOLDER_ORIGIN = 'http://pyreon.invalid'

/**
 * The origin of `url`, or `null` when it has none. The URL parser calls every
 * custom scheme's origin `null` (`app://local/api`, `http+unix://socket/v1`);
 * there the scheme and host name the server, so they stand in for it. Without
 * a host (`data:`, `file:///`) nothing does, and it matches nothing.
 */
function originOf(url: unknown, base?: string): string | null {
  if (url === undefined) return null
  try {
    const { origin, protocol, host } = new URL(String(url), base)
    if (origin !== 'null') return origin

    return host === '' ? null : `${protocol}//${host}`
  } catch {
    return null
  }
}

/**
 * The origin a relative URL lands on: the inbound request's on the server, the
 * document's in the browser (its `baseURI`, so a `<base href>` counts as it
 * does for `fetch`), the location's in a worker.
 */
function ownOrigin(): string {
  const { document, location } = globalThis as { document?: { baseURI?: unknown }; location?: { href?: unknown } }

  return (
    originOf(getAmbientRequest()?.url) ?? originOf(document?.baseURI) ?? originOf(location?.href) ?? PLACEHOLDER_ORIGIN
  )
}

/** True when both URLs resolve to one origin. A URL that does not parse has none. */
export function isSameOrigin(a: string, b: string): boolean {
  const own = ownOrigin()
  const origin = originOf(a, own)

  return origin !== null && origin === originOf(b, own)
}
