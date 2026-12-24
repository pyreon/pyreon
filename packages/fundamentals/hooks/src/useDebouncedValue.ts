import { onUnmount } from '@pyreon/core'
import { effect, isServer, signal } from '@pyreon/reactivity'
import { _lasting } from '@pyreon/reactivity/internal'
import { sameContent } from './same-content'

/**
 * Return a debounced version of a reactive value.
 */
export function useDebouncedValue<T>(getter: () => T, delayMs: number): () => T {
  return _lasting(useDebouncedValue, { getter, delayMs }, (now) => {
    let next = getter()
    let last: (() => T) | undefined
    const debounced = signal<T>(next)
    // Server render: the value is already the initial one; a trailing timer
    // would fire after render and keep the process alive.
    if (isServer) return debounced
    let timer: ReturnType<typeof setTimeout> | undefined

    effect(() => {
      const { getter: read, delayMs: delay } = now()
      const value = read()
      // The next run of a React component brings a new getter, often for the same value.
      const same = read === last ? Object.is(value, next) : sameContent(value, next)
      last = read
      if (same) return
      next = value
      clearTimeout(timer)
      timer = setTimeout(() => {
        debounced.set(value)
      }, delay)
    })

    onUnmount(() => clearTimeout(timer))

    return debounced
  })
}
