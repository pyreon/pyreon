/**
 * ISR config checks shared by `createISRHandler` (startup) and `zero()`
 * (before the config is serialised into the server build, so the message
 * names what the user wrote: `Infinity` would arrive as `null` through JSON).
 * Free of the server runtime, so the Vite plugin can import it.
 */
import type { ISRConfig } from './types'

/** The window (s) of an `isr` block that sets no `revalidate` (also the default when `isr` is left out). */
export const DEFAULT_REVALIDATE = 60

/** Shared window (s) of a never-stale (`revalidate: false`) entry when the app has no positive `revalidate`. */
export const NEVER_STALE_SHARED_WINDOW = 60

function isSeconds(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

/**
 * Reject an ISR config that would misbehave per request (a `null`
 * `sharedCache` threw on every request; an `Infinity` window was sent as
 * `s-maxage=Infinity`; a negative or NaN one silently meant "always stale" or
 * "never stale") with a `[Pyreon]` error at startup.
 */
export function validateIsrConfig(config: Partial<ISRConfig>): void {
  const fail = (what: string): never => {
    throw new Error(`[Pyreon] Invalid isr config: ${what}`)
  }
  // A JS config without `revalidate` (`isr: { cacheKey: 'path-only' }`) gets the default window.
  if (config.revalidate !== undefined && config.revalidate !== false && !isSeconds(config.revalidate)) {
    fail(`revalidate must be a finite number of seconds >= 0, or false (cached until explicitly revalidated); got ${String(config.revalidate)}.`)
  }
  const shared: unknown = config.sharedCache
  if (shared === undefined) return
  if (shared === null || typeof shared !== 'object' || Array.isArray(shared)) {
    fail(`sharedCache must be an object ({} or { staleWhileRevalidate }) or left out; got ${shared === null ? 'null' : typeof shared}.`)
  }
  const swr = (shared as { staleWhileRevalidate?: unknown }).staleWhileRevalidate
  if (swr !== undefined && !isSeconds(swr)) {
    fail(`sharedCache.staleWhileRevalidate must be a finite number of seconds >= 0; got ${String(swr)}.`)
  }
}

