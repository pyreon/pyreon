import type { Middleware, MiddlewareContext } from '@pyreon/server'
import { _grantsSharedCache, _isPromiseLike, _logNoResponse } from '@pyreon/server/internal'
import { _readPath } from '@pyreon/router/internal'
import { _onEveryAnswer } from './answer-headers'
import { sharedBucketWarning } from './rate-limit-state'
import { exemptPathnames, requestPathnames } from './data-request'
import { trustedClientAddress, trustedProxyHops } from './client-address'
import { readablePath } from './route-globs'

// ─── Rate limiting middleware ───────────────────────────────────────────────

export interface RateLimitConfig {
  /** Maximum requests per window; `Infinity` is no limit. Default: `100` */
  max?: number
  /** Length of the time window in milliseconds, at least 1. Default: `60_000` */
  windowMs?: number
  /**
   * Function to extract the client identifier.
   *
   * Default: see `trustProxy` — with no proxy declared, forwarded headers
   * are NOT read and every request shares one bucket.
   */
  key?: (ctx: MiddlewareContext) => string
  /**
   * How many reverse proxies sit in FRONT of this server.
   *
   * `X-Forwarded-For` is a list the request itself carries, and its FIRST
   * entry is whatever the original client claimed. Keying on that entry
   * makes the limiter worthless — a rotating header mints a fresh bucket
   * per request — and worse, lets an attacker prepend a VICTIM's address
   * and exhaust the victim's bucket. So the header is only consulted when
   * the deployment declares that a proxy is actually there.
   *
   * - `false` (default) — do NOT read `X-Forwarded-For` / `X-Real-IP`.
   *   Uses the socket peer a host adapter published on the Request (`remoteAddress(req)`),
   *   otherwise ONE shared bucket for every caller (and a once-per-process
   *   warning saying so). Correct for a directly-exposed server.
   * - `true` / `1` — exactly one trusted proxy: take the LAST entry of
   *   `X-Forwarded-For`, which that proxy wrote and the client cannot forge.
   * - `n` — n trusted proxies: take the n-th entry from the RIGHT. If the
   *   chain is shorter than `n` the configuration does not match reality,
   *   so the header is discarded rather than fallen back to a client-written
   *   entry.
   *
   * Setting this on a server that is NOT behind that many proxies re-opens
   * the spoof, so it is opt-in per deployment, never inferred.
   *
   * Default: `false`
   */
  trustProxy?: boolean | number
  /**
   * Custom response when rate limited. A request over the limit gets the
   * default 429 when this returns anything but the global `Response`.
   */
  onLimit?: (ctx: MiddlewareContext) => Response
  /** URL patterns to rate limit (glob-style). Default: all paths. */
  include?: string[]
  /** URL patterns to exclude from rate limiting. One that does not decode (`'/50%'`) excludes nothing: write `'/50%25'`. */
  exclude?: string[]
}

interface RateLimitEntry {
  count: number
  resetAt: number
}

/**
 * A number that decides how many requests get through is checked when the
 * middleware is created: `NaN`, a string or a value out of range is a
 * configuration error, not a different limit.
 */
function checkedLimit(value: unknown, name: string, min: number, max: number): number {
  if (typeof value === 'number' && value >= min && value <= max) return value
  throw new Error(
    `[Pyreon] rateLimitMiddleware: \`${name}\` must be a number ${max === Infinity ? `≥ ${min}` : `from ${min} to ${max}`}, got ${typeof value === 'number' ? String(value) : typeof value}.`,
  )
}

/** The names these options had before. A limit set under one of them would not apply, so it stops the start. */
const FORMER_NAMES: Record<string, string> = {
  window: '`window` (seconds) is `windowMs` (milliseconds): rename it and multiply by 1000',
  keyFn: '`keyFn` is `key`: rename it',
}

function checkedWindow(config: RateLimitConfig): { max: number; windowMs: number } {
  for (const name in FORMER_NAMES) {
    if (name in config) throw new Error(`[Pyreon] rateLimitMiddleware: ${FORMER_NAMES[name]}.`)
  }
  const max = checkedLimit(config.max ?? 100, 'max', 0, Infinity)
  const windowMs = checkedLimit(config.windowMs ?? 60_000, 'windowMs', 1, Number.MAX_SAFE_INTEGER)
  if (process.env.NODE_ENV !== 'production' && windowMs < 1000) {
    console.warn(
      `[Pyreon] rateLimitMiddleware: \`windowMs: ${windowMs}\` is a window of less than a second. ` +
        'The value is in milliseconds: one minute is `60_000`.',
    )
  }

  return { max, windowMs }
}

/** The rules of `exclude` that name an address. One that does not decode names none, so it takes nothing out of the limit. */
const addressRules = (rules: readonly string[]): string[] =>
  rules.filter((rule) => {
    try {
      decodeURIComponent(rule)

      return true
    } catch {
      if (process.env.NODE_ENV !== 'production') {
        console.warn(`[Pyreon] rateLimitMiddleware: \`exclude\` has ${JSON.stringify(rule)}, which is no address, so it excludes nothing. Write a % in a name as %25.`)
      }

      return false
    }
  })

/**
 * Rate limiting middleware — limits requests per client within a time window.
 * Uses an in-memory store (suitable for single-instance deployments).
 *
 * @example
 * import { rateLimitMiddleware } from "@pyreon/zero/rate-limit"
 *
 * // 100 requests per minute (default)
 * rateLimitMiddleware()
 *
 * // Strict API rate limiting
 * rateLimitMiddleware({
 *   max: 20,
 *   windowMs: 60_000,
 *   include: ["/api/*"],
 * })
 *
 * // Behind a single reverse proxy (nginx, a cloud load balancer):
 * rateLimitMiddleware({ trustProxy: true })
 *
 * // Or key on something you control end-to-end:
 * rateLimitMiddleware({ key: (ctx) => userIdFrom(ctx) ?? "anon" })
 */
export function rateLimitMiddleware(config: RateLimitConfig = {}): Middleware {
  const { onLimit, include, trustProxy = false } = config
  const exclude = config.exclude && addressRules(config.exclude)
  const { max, windowMs } = checkedWindow(config)
  const keyFn = config.key ?? makeDefaultKeyFn(trustProxy)

  const store = new Map<string, RateLimitEntry>()
  const MAX_STORE_SIZE = 10000
  let lastCleanup = Date.now()
  const counted = new WeakSet<MiddlewareContext>()

  // Inline cleanup — runs during request processing, no setInterval needed.
  // Evicts expired entries when store exceeds half capacity or on window boundary.
  function cleanupIfNeeded(now: number) {
    if (store.size < MAX_STORE_SIZE / 2 && now - lastCleanup < windowMs) return
    lastCleanup = now
    for (const [key, entry] of store) {
      if (entry.resetAt <= now) store.delete(key)
    }
    // HARD cap. The expired-sweep above only removes entries whose
    // window has elapsed. An attacker flooding unique keys WITHIN one
    // window (a spoofed `X-Forwarded-For` under `trustProxy`, or a custom
    // header-derived `key`) produces only fresh entries, so the sweep
    // frees nothing and `store.set` grows the Map without bound — an
    // unauthenticated memory-exhaustion DoS. `MAX_STORE_SIZE` was a
    // declared constant used ONLY as a sweep trigger, never enforced.
    // Map preserves insertion order, so evicting from the front drops
    // the oldest trackers first (acceptable: an evicted attacker key
    // simply gets a fresh window — no bypass of legitimate limits since
    // a real client re-inserts and is immediately re-tracked).
    while (store.size > MAX_STORE_SIZE) {
      const oldest = store.keys().next().value
      if (oldest === undefined) break
      store.delete(oldest)
    }
  }

  return (ctx: MiddlewareContext) => {
    // Check include/exclude patterns
    // Pathname only: `ctx.path` carries the query string, so an exact rule
    // like `include: ['/login']` was dodged by requesting `/login?a=1`.
    // A request that acts for a page (a client navigation's data request, an
    // action) is a request for that page AND for its endpoint: an `include`
    // rule on either path applies (#5084).
    const hits = (patterns: string[], pathnames: string[]): boolean =>
      patterns.some((p) => pathnames.some((n) => matchSimpleGlob(p, readablePath(n))))
    // One request counts once, however many pages it acts for.
    if (counted.has(ctx)) return
    if (include && !hits(include, requestPathnames(ctx))) return
    if (exclude && hits(exclude, exemptPathnames(ctx))) return
    counted.add(ctx)

    const key = keyFn(ctx)
    const now = Date.now()

    cleanupIfNeeded(now)

    let entry = store.get(key)

    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs }
      store.set(key, entry)
    }

    entry.count++
    const remaining = Math.max(0, max - entry.count)
    const resetSeconds = Math.ceil((entry.resetAt - now) / 1000)

    // Set rate limit headers on every answer: a page and zero's own answers
    // read `ctx.headers`, an API route's own Response gets them through the
    // response hook (one it sets itself wins). Never onto an answer that
    // grants shared caching itself: a CDN would store one visitor's count.
    const limits = new Headers({
      'X-RateLimit-Limit': String(max),
      'X-RateLimit-Remaining': String(remaining),
      'X-RateLimit-Reset': String(resetSeconds),
    })
    limits.forEach((value, name) => ctx.headers.set(name, value))
    _onEveryAnswer(ctx, limits, _grantsSharedCache)

    if (entry.count > max) {
      const tooMany = () =>
        new Response(JSON.stringify({ error: 'Too many requests' }), {
          status: 429,
          headers: {
            'Content-Type': 'application/json',
            'Retry-After': String(resetSeconds),
            'X-RateLimit-Limit': String(max),
            'X-RateLimit-Remaining': '0',
            'X-RateLimit-Reset': String(resetSeconds),
          },
        })
      if (!onLimit) return tooMany()
      const read = (answer: unknown): Response => {
        if (answer instanceof Response) return answer
        if (answer !== undefined && answer !== null) {
          _logNoResponse(answer, onLimit, 'The `onLimit` of a rateLimitMiddleware', 'the request got the default 429')
        }

        return tooMany()
      }
      const answer: unknown = onLimit(ctx)

      // An app may call this middleware itself and look at the result: what answers at once still does.
      return _isPromiseLike(answer) ? Promise.resolve(answer).then(read) : read(answer)
    }
  }
}

/** Bucket every caller shares when no trustworthy identifier is reachable. */
const SHARED_BUCKET_KEY = 'shared'


/**
 * Build the default key extractor for a given `trustProxy` setting.
 *
 * The rule: only read a forwarded header when the deployment has declared
 * how many proxies wrote it. The client controls every entry it can reach,
 * so an undeclared chain has no trustworthy element at all.
 */
function makeDefaultKeyFn(trustProxy: boolean | number): (ctx: MiddlewareContext) => string {
  const hops = trustedProxyHops(trustProxy)

  return (ctx: MiddlewareContext): string => {
    const address = trustedClientAddress(ctx, hops)
    if (address !== undefined) return address

    if (!sharedBucketWarning.warned) {
      sharedBucketWarning.warned = true
      console.warn(
        '[Pyreon] rateLimitMiddleware: no trustworthy client identifier — every ' +
          'request shares ONE bucket. Pass `trustProxy` (the number of reverse ' +
          'proxies in front of this server) if a proxy sets X-Forwarded-For, or ' +
          'pass `key` to key on something you control (a session/user id).',
      )
    }

    return SHARED_BUCKET_KEY
  }
}

/** Simple glob matching for path patterns. Supports trailing `*`. `path` is from {@link readablePath}. */
function matchSimpleGlob(pattern: string, path: string): boolean {
  if (pattern.endsWith('/*')) {
    return path.startsWith(_readPath(pattern.slice(0, -1), true))
  }

  return _readPath(pattern, true) === path
}
