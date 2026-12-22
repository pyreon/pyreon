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

function originOf(url: unknown, base?: string): string | null {
  try {
    const { origin } = new URL(String(url), base)

    return origin === 'null' ? null : origin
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
