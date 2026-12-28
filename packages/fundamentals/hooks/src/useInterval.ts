import { onUnmount } from '@pyreon/core'
import { effect, isServer } from '@pyreon/reactivity'
import { _lasting } from '@pyreon/reactivity/internal'

export type UseInterval = (
  callback: () => void,
  delay: number | null | (() => number | null),
) => void

/**
 * Declarative `setInterval` with auto-cleanup.
 *
 * `delay` can be:
 * - a number (ms) — fixed interval
 * - `null` — paused
 * - a getter `() => number | null` — reactive interval that restarts when
 *   the returned value changes (e.g. signal-derived). Returning `null`
 *   pauses; returning a number resumes.
 *
 * @example
 * useInterval(() => tick(), 1000)
 *
 * @example
 * const running = signal(true)
 * useInterval(() => tick(), () => running() ? 1000 : null)
 */
export const useInterval: UseInterval = (callback, delay) => {
  // Server render: a permanent interval would never be cleared (SSR components
  // never unmount) and would keep the process alive. Schedule nothing.
  if (isServer) return

  _lasting(useInterval, { callback, delay }, (now) => {
    let intervalId: ReturnType<typeof setInterval> | null = null
    let current: number | null = null

    const stop = () => {
      if (intervalId != null) {
        clearInterval(intervalId)
        intervalId = null
      }
    }

    effect(() => {
      const { delay: given } = now()
      const next = typeof given === 'function' ? given() : given
      // The same time again does not start it over: a component that runs every second has one that is due in ten.
      if (next === current) return
      current = next
      stop()
      if (next != null) intervalId = setInterval(() => now().callback(), next)
    })

    onUnmount(stop)
  })
}

export default useInterval
