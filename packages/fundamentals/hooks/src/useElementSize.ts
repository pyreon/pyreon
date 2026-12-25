import { isServer, signal } from '@pyreon/reactivity'
import { _lasting } from '@pyreon/reactivity/internal'
import { watchElement } from './watch-element'

export interface Size {
  width: number
  height: number
}

/**
 * Observe element dimensions reactively via ResizeObserver.
 *
 * The element getter is TRACKED from mount on, so an element that appears
 * (or changes) after mount is measured — see `useIntersection`.
 */
export function useElementSize(getEl: () => HTMLElement | null): () => Size {
  return _lasting(useElementSize, getEl, makeElementSize)
}

function makeElementSize(getEl: () => () => HTMLElement | null): () => Size {
  const size = signal<Size>({ width: 0, height: 0 })
  if (isServer) return size

  watchElement(() => getEl()(), (el) => {
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return
      const { width, height } = entry.contentRect
      size.set({ width, height })
    })
    observer.observe(el)

    // Initial measurement
    const rect = el.getBoundingClientRect()
    size.set({ width: rect.width, height: rect.height })

    return () => observer.disconnect()
  })

  return size
}
