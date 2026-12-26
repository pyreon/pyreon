import { useLocaleSource } from '@pyreon/core'
import { effect, isServer, signal, untrack } from '@pyreon/reactivity'
import { _lasting } from '@pyreon/reactivity/internal'
import { onHookCleanup } from './lifecycle'

type TimeUnit = 'second' | 'minute' | 'hour' | 'day' | 'week' | 'month' | 'year'

interface TimeInterval {
  unit: TimeUnit
  seconds: number
}

const INTERVALS: TimeInterval[] = [
  { unit: 'year', seconds: 31536000 },
  { unit: 'month', seconds: 2592000 },
  { unit: 'week', seconds: 604800 },
  { unit: 'day', seconds: 86400 },
  { unit: 'hour', seconds: 3600 },
  { unit: 'minute', seconds: 60 },
  { unit: 'second', seconds: 1 },
]

/**
 * Determine how often to update based on the age of the timestamp.
 * Recent times update more frequently.
 */
function getRefreshInterval(diffSeconds: number): number {
  if (diffSeconds < 60) return 1000 // every second for <1min
  if (diffSeconds < 3600) return 30_000 // every 30s for <1hr
  if (diffSeconds < 86400) return 300_000 // every 5min for <1day
  return 3600_000 // every hour for older
}

export interface UseTimeAgoOptions {
  /**
   * Custom formatter, in place of the default text in the language of the locale source. Receives the value, unit, and whether it's in the past.
   * The "just now" bucket (under 5 seconds) is passed as `(0, 'second', isPast)`.
   */
  formatter?: (value: number, unit: TimeUnit, isPast: boolean) => string
  /** Update interval override in ms. If not set, adapts based on age. */
  intervalMs?: number
}

// The last language's formatter: building one is the slow part, and the instances on a page share a language.
let format: Intl.RelativeTimeFormat | undefined
let formatLocale: string | undefined

/** The text in the language of `locale`, from `Intl`. English says "just now" where `Intl` would say "now". */
function defaultText(locale: string, value: number, unit: TimeUnit, isPast: boolean): string {
  if (value === 0 && /^en\b/.test(locale)) return 'just now'
  if (format === undefined || locale !== formatLocale) {
    format = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
    formatLocale = locale
  }

  return format.format(isPast ? -value : value, unit)
}

/**
 * Compute the relative time string for a given timestamp.
 */
function computeTimeAgo(
  date: Date | number,
  formatter: (value: number, unit: TimeUnit, isPast: boolean) => string,
): string {
  const now = Date.now()
  const target = typeof date === 'number' ? date : date.getTime()
  const diff = Math.abs(now - target)
  const diffSeconds = Math.floor(diff / 1000)
  const isPast = target < now

  // Routed through the formatter (as `0 seconds`) rather than returned as a
  // hard-coded English string, so an i18n formatter covers this bucket too.
  if (diffSeconds < 5) return formatter(0, 'second', isPast)

  for (const { unit, seconds } of INTERVALS) {
    const value = Math.floor(diffSeconds / seconds)
    if (value >= 1) return formatter(value, unit, isPast)
  }

  /* v8 ignore next — unreachable: line 68 returns for diffSeconds < 5, and the
     `second` interval (seconds=1) yields value = diffSeconds >= 5 >= 1, so the
     loop always returns first. Defensive fallback only. */
  return formatter(0, 'second', isPast)
}

/**
 * Reactive relative time that auto-updates.
 * Returns a signal that displays "2 minutes ago", "just now", etc.
 *
 * The text is in the language of the nearest locale source (an `<I18nProvider>`,
 * `provideLocale`, zero's locale routing) and follows a switch. Without one it is English.
 *
 * @param date - Date object, timestamp, or reactive getter
 *
 * @example
 * ```tsx
 * const timeAgo = useTimeAgo(post.createdAt)
 * <span>{timeAgo}</span>
 * // Renders: "5 minutes ago" → "6 minutes ago" (auto-updates)
 *
 * // With reactive date:
 * const timeAgo = useTimeAgo(() => selectedPost().createdAt)
 *
 * // With custom formatter:
 * const timeAgo = useTimeAgo(date, {
 *   formatter: (value, unit, isPast) => t('time.' + unit, { count: value })
 * })
 * ```
 */
export function useTimeAgo(
  date: Date | number | (() => Date | number),
  options?: UseTimeAgoOptions,
): () => string {
  return _lasting(useTimeAgo, { date, options }, makeTimeAgo)
}

function makeTimeAgo(
  now: () => { date: Date | number | (() => Date | number); options: UseTimeAgoOptions | undefined },
): () => string {
  // Captured at setup, like any context: a timer has no component scope to read it from.
  const locale = untrack(now).options?.formatter ? undefined : useLocaleSource()?.locale
  const formatter = (value: number, unit: TimeUnit, isPast: boolean): string =>
    now().options?.formatter?.(value, unit, isPast) ?? defaultText(locale?.() ?? 'en', value, unit, isPast)
  const resolveDate = (): Date | number => {
    const { date } = now()

    return typeof date === 'function' ? date() : date
  }

  const result = signal('')

  // Server render: compute the string once and schedule nothing. A refresh
  // timer here would never be cleared (SSR components never unmount) and
  // would keep the process alive after the render has finished.
  if (isServer) {
    result.set(computeTimeAgo(resolveDate(), formatter))
    return result
  }

  // Disposed flag prevents timer chain from continuing after cleanup.
  // Without this, the setTimeout callback could fire after the component
  // unmounts, scheduling yet another timer indefinitely.
  let timer: ReturnType<typeof setTimeout> | undefined
  let disposed = false

  function render(d: Date | number): void {
    result.set(computeTimeAgo(d, formatter))
    // (Re)schedule with an adaptive interval — the age just changed, so the
    // refresh cadence may have too.
    if (timer !== undefined) clearTimeout(timer)
    const target = typeof d === 'number' ? d : d.getTime()
    const diffSeconds = Math.floor(Math.abs(Date.now() - target) / 1000)
    const interval = now().options?.intervalMs ?? getRefreshInterval(diffSeconds)
    timer = setTimeout(tick, interval)
  }

  function tick(): void {
    if (disposed) return
    render(untrack(resolveDate))
  }

  // The date is read INSIDE an effect so a reactive getter is tracked: a
  // change re-renders immediately and restarts the timer. It used to be read
  // only by the timer, so `useTimeAgo(() => post().createdAt)` kept showing
  // the previous post's age until the next tick (up to an hour later).
  const e = effect(() => {
    const d = resolveDate()
    locale?.() // a switch renders the text again
    untrack(() => render(d))
  })

  onHookCleanup(() => {
    disposed = true
    e.dispose()
    /* v8 ignore next — `timer` is always a live timeout id here (render()
       runs synchronously in the effect above, before this registers). */
    if (timer !== undefined) clearTimeout(timer)
  })

  return result
}
