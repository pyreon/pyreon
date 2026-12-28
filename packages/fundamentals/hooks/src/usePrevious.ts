import { effect, signal } from '@pyreon/reactivity'
import { _lasting } from '@pyreon/reactivity/internal'
import { sameContent } from './same-content'

/**
 * Track the previous value of a reactive getter.
 * Returns undefined on first access.
 */
export function usePrevious<T>(getter: () => T): () => T | undefined {
  return _lasting(usePrevious, getter, makePrevious<T>)
}

function makePrevious<T>(now: () => () => T): () => T | undefined {
  const prev = signal<T | undefined>(undefined)
  let current: T | undefined
  let last: (() => T) | undefined

  effect(() => {
    const getter = now()
    const next = getter()
    // The next run of a React component brings a new getter, often for the same value.
    const same = getter !== last && sameContent(next, current, true)
    last = getter
    if (!same) prev.set(current)
    current = next
  })

  return prev
}
