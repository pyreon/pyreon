/**
 * Request logging middleware.
 *
 * Logs each request once its response exists: method, path, status and
 * duration (from the logger's middleware to the final response being
 * produced, so time to the response headers: a streamed body is still being
 * sent). A request that failed with an error is logged with it.
 * Supports custom formatters and log levels.
 *
 * @example
 * ```ts
 * import { loggerMiddleware } from "@pyreon/zero"
 *
 * // src/entry-server.ts
 * export default createServer({
 *   routes,
 *   middleware: [loggerMiddleware()],
 * })
 * ```
 */
import { _noteReported } from '@pyreon/core/internal'
import type { Middleware, MiddlewareContext } from '@pyreon/server'
import { oncePerRequest } from '@pyreon/server/internal-shared'
import { _readPath } from '@pyreon/router/internal'
import { requestUrl } from './data-request'
import { trustedClientAddress, trustedProxyHops } from './client-address'
import { onResponse } from './response-hooks'
import { readablePath } from './route-globs'
import { _doesNotProtect } from './shared-cache-gate'

export interface LoggerConfig {
  /**
   * Log level — controls which requests are logged.
   * - "all": log every request
   * - "none": disable logging
   * Default: "all"
   */
  level?: 'all' | 'none'
  /**
   * Custom log formatter. Receives request details and returns
   * the string to log (or null to skip).
   */
  format?: (entry: LogEntry) => string | null
  /**
   * Skip logging for these path prefixes.
   * Default: ["/__", "/@", "/node_modules"]
   */
  skip?: string[]
  /**
   * Enable colorized output (ANSI codes).
   * Default: true in development, false in production.
   */
  colors?: boolean
  /**
   * How many reverse proxies sit in FRONT of this server, for `LogEntry.ip`.
   * Same semantics as `rateLimitMiddleware`'s `trustProxy`: with `false`
   * (default) forwarded headers are NOT read (a client can write any
   * `X-Forwarded-For` it likes) and `ip` is the socket address; with `n` it is
   * the `n`-th `X-Forwarded-For` entry from the right (the one your `n`-th
   * proxy wrote), else `X-Real-IP`. Setting it on a server that is not behind
   * that many proxies lets clients choose the logged address.
   *
   * Default: `false`
   */
  trustProxy?: boolean | number
}

export interface LogEntry {
  method: string
  path: string
  /** The final response's HTTP status (a 500 for a request that failed). */
  status: number
  /**
   * Milliseconds from the logger's middleware to the final response being
   * produced (after ISR, compression and every other response hook that runs
   * before the logger's). Time to the response headers: a streamed body may
   * still be sending.
   */
  duration: number
  timestamp: Date
  userAgent?: string | undefined
  /**
   * The client's address. Without `trustProxy` it is the SOCKET address the
   * node and bun adapters supply: behind a reverse proxy or load balancer
   * that is the proxy's address, and it is `undefined` on the Vercel,
   * Netlify, Cloudflare and Deno adapters (no socket address is handed to
   * the app there). Forwarded headers are read only with `trustProxy`.
   */
  ip?: string | undefined
  /**
   * The error the request FAILED with: the server caught it and answered
   * with an error status (a throwing middleware, API route or render).
   */
  error?: unknown
  /**
   * An error reported through `ctx.reportError` (a failed server action)
   * while the request was answered normally: `status` is what was sent.
   * Not a failed request.
   */
  reportedError?: unknown
}

const COLORS = {
  reset: '\x1b[0m',
  dim: '\x1b[2m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  red: '\x1b[31m',
  cyan: '\x1b[36m',
  magenta: '\x1b[35m',
}

function methodColor(method: string, colors: boolean): string {
  if (!colors) return method.padEnd(7)
  const padded = method.padEnd(7)
  switch (method) {
    case 'GET': return `${COLORS.green}${padded}${COLORS.reset}`
    case 'POST': return `${COLORS.cyan}${padded}${COLORS.reset}`
    case 'PUT': return `${COLORS.yellow}${padded}${COLORS.reset}`
    case 'PATCH': return `${COLORS.yellow}${padded}${COLORS.reset}`
    case 'DELETE': return `${COLORS.red}${padded}${COLORS.reset}`
    default: return `${COLORS.magenta}${padded}${COLORS.reset}`
  }
}

function statusColor(status: number, colors: boolean): string {
  if (!colors) return String(status)
  const color = status >= 500 ? COLORS.red : status >= 400 ? COLORS.yellow : status >= 300 ? COLORS.cyan : COLORS.green

  return `${color}${status}${COLORS.reset}`
}

function defaultFormat(entry: LogEntry, colors: boolean): string {
  const dur = entry.duration < 1
    ? '<1ms'
    : entry.duration < 1000
      ? `${Math.round(entry.duration)}ms`
      : `${(entry.duration / 1000).toFixed(2)}s`

  const dim = colors ? COLORS.dim : ''
  const reset = colors ? COLORS.reset : ''

  const reported = entry.error === undefined && entry.reportedError !== undefined ? ' (error reported)' : ''

  return `  ${methodColor(entry.method, colors)} ${entry.path} ${statusColor(entry.status, colors)} ${dim}${dur}${reset}${reported}`
}

/**
 * Print one entry: `console.error` with the error for a failed request,
 * `console.warn` with it for a reported error on a request that was answered
 * normally, `console.log` otherwise.
 */
function emit(entry: LogEntry, config: LoggerConfig | undefined, colors: boolean): void {
  const line = config?.format ? config.format(entry) : defaultFormat(entry, colors)
  if (!line) return
  if (entry.error !== undefined) {
    // oxlint-disable-next-line no-console
    console.error(line, entry.error)
    return
  }
  if (entry.reportedError !== undefined) {
    _noteReported(entry.reportedError)
    // oxlint-disable-next-line no-console
    console.warn(line, entry.reportedError)
    return
  }
  // oxlint-disable-next-line no-console
  console.log(line)
}

/**
 * Request logging middleware.
 *
 * Logs each request once, when its final response exists: method, path,
 * status and duration. Put it FIRST in the middleware list so the duration
 * covers the other middleware too. The duration ends when the response is
 * produced (time to headers), not when a streamed body finishes; the logger
 * never holds or reads the response. A request that failed is logged with
 * its error status and the error, through `console.error`; an error reported
 * through `ctx.reportError` on a request that was still answered (a failed
 * server action) is logged with the status sent, marked as reported, through
 * `console.warn`. An error while a STREAMED body is already sending is not on
 * the line (the line was written when the response started); `onError`
 * receives it with phase `'stream'`. Runs from the response hooks every
 * entry applies: `createServer`, `zero dev` and `@pyreon/server`'s
 * `createHandler`. Calling the middleware by hand outside them logs nothing:
 * there is no response to report.
 *
 * @example
 * ```ts
 * // Basic usage
 * loggerMiddleware()
 *
 * // Custom format
 * loggerMiddleware({
 *   format: (e) => `${e.method} ${e.path} ${e.status} (${e.duration}ms)`,
 * })
 * ```
 */
export function loggerMiddleware(config?: LoggerConfig): Middleware {
  const level = config?.level ?? 'all'
  if (level === 'none') return _doesNotProtect(() => {})

  const skip = config?.skip ?? ['/__', '/@', '/node_modules']
  const isDev = typeof process !== 'undefined' && process.env.NODE_ENV !== 'production'
  const colors = config?.colors ?? isDev
  const hops = trustedProxyHops(config?.trustProxy ?? false)

  return _doesNotProtect(oncePerRequest((ctx: MiddlewareContext) => {
    // Skip internal paths
    // The URL the request was sent to: a request that acts for a page (a data
    // request, an action) shows middleware that page in `ctx.url`, but it is
    // logged as what it is.
    const sent = requestUrl(ctx)
    const path = readablePath(sent.pathname)
    if (skip.some((p) => path.startsWith(_readPath(p, true)))) return

    const start = performance.now()
    const entry: LogEntry = {
      method: ctx.req.method ?? 'GET',
      path: sent.pathname + sent.search,
      status: 0,
      duration: 0,
      timestamp: new Date(),
      userAgent: ctx.req.headers.get('user-agent') ?? undefined,
      ip: trustedClientAddress(ctx, hops),
    }

    onResponse(ctx, (response, _request, outcome) => {
      entry.status = response.status
      entry.duration = performance.now() - start
      if (outcome?.error !== undefined) entry.error = outcome.error
      if (outcome?.reported !== undefined) entry.reportedError = outcome.reported
      emit(entry, config, colors)

      return response
    })
  }))
}
