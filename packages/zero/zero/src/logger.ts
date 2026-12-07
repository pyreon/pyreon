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
 * export default defineConfig({
 *   middleware: [loggerMiddleware()],
 * })
 * ```
 */
import type { Middleware, MiddlewareContext } from '@pyreon/server'
import { onResponse } from './response-hooks'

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
  /** The client's socket address, when the runtime adapter supplied one. */
  ip?: string | undefined
  /** The error the server caught while answering this request, if any. */
  error?: unknown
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

  return `  ${methodColor(entry.method, colors)} ${entry.path} ${statusColor(entry.status, colors)} ${dim}${dur}${reset}`
}

/** Print one entry: `console.error` with the error for a failed request, `console.log` otherwise. */
function emit(entry: LogEntry, config: LoggerConfig | undefined, colors: boolean): void {
  const line = config?.format ? config.format(entry) : defaultFormat(entry, colors)
  if (!line) return
  if (entry.error !== undefined) {
    // oxlint-disable-next-line no-console
    console.error(line, entry.error)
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
 * its 500 and the error, through `console.error`. Runs from the response
 * hook `createServer` and `zero dev` apply to every response.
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
  if (level === 'none') return () => {}

  const skip = config?.skip ?? ['/__', '/@', '/node_modules']
  const isDev = typeof process !== 'undefined' && process.env.NODE_ENV !== 'production'
  const colors = config?.colors ?? isDev

  return (ctx: MiddlewareContext) => {
    // Skip internal paths
    if (skip.some((p) => ctx.url.pathname.startsWith(p))) return

    const start = performance.now()
    const remote = ctx.locals.remoteAddress
    const entry: LogEntry = {
      method: ctx.req.method ?? 'GET',
      path: ctx.path,
      status: 0,
      duration: 0,
      timestamp: new Date(),
      userAgent: ctx.req.headers.get('user-agent') ?? undefined,
      ip: typeof remote === 'string' ? remote : undefined,
    }

    onResponse(ctx, (response, _request, error) => {
      entry.status = response.status
      entry.duration = performance.now() - start
      if (error !== undefined) entry.error = error
      emit(entry, config, colors)

      return response
    })
  }
}
