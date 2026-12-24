import { isServer, runUntracked, signal } from '@pyreon/reactivity'
import { _lasting } from '@pyreon/reactivity/internal'
import { watchElement } from './watch-element'

/**
 * Observe element intersection reactively.
 *
 * The element getter is TRACKED from mount on: when it reads a signal (a
 * signal-backed ref, a `<Show>`-gated element held in a signal), the observer
 * follows it — observing the element when it appears and switching when it
 * changes. It used to be read once in `onMount`, so an element that did not
 * exist yet at mount was never observed at all.
 */
export function useIntersection(
  getEl: () => HTMLElement | null,
  options?: IntersectionObserverInit,
): () => IntersectionObserverEntry | null {
  return _lasting(useIntersection, { getEl, options }, makeIntersection)
}

function makeIntersection(
  now: () => { getEl: () => HTMLElement | null; options: IntersectionObserverInit | undefined },
): () => IntersectionObserverEntry | null {
  const entry = signal<IntersectionObserverEntry | null>(null)
  if (isServer) return entry

  watchElement(() => now().getEl(), (el) => {
    const observer = new IntersectionObserver(([e]) => {
      if (e) entry.set(e)
    }, runUntracked(now).options)
    observer.observe(el)

    return () => observer.disconnect()
  })

  return entry
}
