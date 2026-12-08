import type { MiddlewareContext } from '@pyreon/server'
import { remoteAddress } from '@pyreon/server'

/**
 * The number of trusted reverse proxies a `trustProxy` option declares
 * (`true` = one, `false` = none).
 */
export function trustedProxyHops(trustProxy: boolean | number): number {
  return trustProxy === true ? 1 : trustProxy === false ? 0 : Math.floor(trustProxy)
}

/**
 * The client's address as far as it can be trusted, or `undefined`.
 *
 * The rule: a forwarded header is read only when the deployment declared how
 * many proxies wrote it (`hops`); the client controls every entry it can
 * reach, so an undeclared chain has no trustworthy element at all. With
 * `hops > 0`: the `hops`-th entry from the RIGHT of `X-Forwarded-For` (a chain
 * shorter than declared is discarded, never fallen back to a client-written
 * entry), else `X-Real-IP`. Otherwise, or when neither is present: the socket
 * peer a host adapter published on the Request (`remoteAddress(req)` from
 * `@pyreon/server`: node and bun adapters, `zero dev`; nothing in the request
 * can forge it).
 */
export function trustedClientAddress(ctx: MiddlewareContext, hops: number): string | undefined {
  if (hops > 0) {
    const forwarded = ctx.req.headers.get('x-forwarded-for')
    if (forwarded) {
      const chain = forwarded
        .split(',')
        .map((part) => part.trim())
        .filter((part) => part.length > 0)
      const entry = chain[chain.length - hops]
      if (entry !== undefined) return entry
    }
    // `X-Real-IP` carries a single value written by the nearest proxy.
    const realIp = ctx.req.headers.get('x-real-ip')?.trim()
    if (realIp) return realIp
  }

  return remoteAddress(ctx.req)
}
