import { onUnmount } from '@pyreon/core'
import { effect, isServer, runUntracked } from '@pyreon/reactivity'
import { _lasting } from '@pyreon/reactivity/internal'

export type UseTimeout = (
  callback: () => void,
  delay: number | null,
) => { reset: () => void; clear: () => void }

/**
 * Declarative `setTimeout` with auto-cleanup.
 * Pass `null` as `delay` to disable. Returns `reset` and `clear` controls.
 * In Pyreon, components run once — callback is captured at setup time.
 */
export const useTimeout: UseTimeout = (callback, delay) =>
  _lasting(useTimeout, { callback, delay }, (now) => {
    let timer: ReturnType<typeof setTimeout> | null = null
    let current: number | null = null

    const clear = () => {
      if (timer != null) {
        clearTimeout(timer)
        timer = null
      }
    }

    const reset = () => {
      // Server render: never start the timer (it would run the callback after
      // render and keep the process alive). `reset` stays callable and inert.
      if (isServer) return
      clear()
      const ms = runUntracked(now).delay
      if (ms !== null) {
        timer = setTimeout(() => {
          timer = null
          now().callback()
        }, ms)
      }
    }

    // Start the timer immediately, and again with another time.
    if (!isServer) {
      effect(() => {
        const next = now().delay
        if (next === current) return
        current = next
        reset()
      })
    }

    onUnmount(() => clear())

    return { reset, clear }
  })

export default useTimeout
