import { onMount } from '@pyreon/core'
import { effect } from '@pyreon/reactivity'

/**
 * Observes an element and calls `onIntersect` once it is 200px or less from the viewport.
 * Stops after the first intersection, on unmount and while `wanted` says no.
 *
 * @param getElement - Getter for the target element (may be undefined before mount).
 * @param onIntersect - Callback fired when the element becomes visible.
 * @param wanted - Whether to observe; read again when a signal in it changes. Default: always.
 */
export function useIntersectionObserver(
  getElement: () => HTMLElement | undefined,
  onIntersect: () => void,
  wanted: () => boolean = () => true,
) {
  onMount(() => {
    const el = getElement()
    if (!el) return

    // Its cleanup runs when `wanted` changes and, owned by the component, at unmount.
    effect(() => {
      if (!wanted()) return undefined

      const observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              onIntersect()
              observer.disconnect()
            }
          }
        },
        { rootMargin: '200px' },
      )

      observer.observe(el)

      return () => observer.disconnect()
    })
  })
}
