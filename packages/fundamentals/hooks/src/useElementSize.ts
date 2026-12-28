import { isServer, runUntracked, signal } from '@pyreon/reactivity'
import { _lasting } from '@pyreon/reactivity/internal'
import { watchElement } from './watch-element'

export interface Size {
  width: number
  height: number
}

export interface UseElementSizeOptions {
  /**
   * What to measure. `'content-box'` is the room for the children, without padding and border. `'border-box'` is the whole
   * element. Default: `'content-box'`.
   */
  box?: 'content-box' | 'border-box' | undefined
}

/**
 * Observe element dimensions reactively via ResizeObserver.
 *
 * The size is 0 × 0 until the observer reports for the first time. That is before the browser paints the element.
 *
 * The element getter is TRACKED from mount on, so an element that appears
 * (or changes) after mount is measured — see `useIntersection`.
 */
export function useElementSize(getEl: () => HTMLElement | null, options?: UseElementSizeOptions): () => Size {
  return _lasting(useElementSize, { getEl, options }, makeElementSize)
}

function makeElementSize(
  now: () => { getEl: () => HTMLElement | null; options: UseElementSizeOptions | undefined },
): () => Size {
  const size = signal<Size>({ width: 0, height: 0 })
  if (isServer) return size

  watchElement(() => now().getEl(), (el) => {
    const box = runUntracked(now).options?.box ?? 'content-box'
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return
      const [border] = box === 'border-box' ? entry.borderBoxSize : []
      if (border) {
        // Sizes along the line and across the lines: in vertical text the line runs from top to bottom.
        const { inlineSize, blockSize } = border
        const isVertical = /^(vertical|sideways)/.test(getComputedStyle(el).writingMode)
        size.set({ width: isVertical ? blockSize : inlineSize, height: isVertical ? inlineSize : blockSize })
      } else {
        const { width, height } = entry.contentRect
        size.set({ width, height })
      }
    })
    observer.observe(el, { box })

    return () => observer.disconnect()
  })

  return size
}
