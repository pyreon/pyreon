import { onMount, onUnmount } from '@pyreon/core'
import { effect, signal } from '@pyreon/reactivity'

/**
 * Observe the element that `getEl` gives. Nothing is read before mount (a ref is still null during setup). From then on the getter
 * is tracked, and `observe` runs again when it gives another element. `observe` gives back how to stop.
 */
export function watchElement(getEl: () => HTMLElement | null, observe: (el: HTMLElement) => () => void): void {
  const mounted = signal(false)
  let el: HTMLElement | null = null
  let stop: (() => void) | undefined

  const watch = effect(() => {
    const next = mounted() ? getEl() : null
    if (next === el) return
    stop?.()
    el = next
    stop = next ? observe(next) : undefined
  })

  onMount(() => {
    mounted.set(true)
    return undefined
  })
  onUnmount(() => {
    watch.dispose()
    stop?.()
  })
}
