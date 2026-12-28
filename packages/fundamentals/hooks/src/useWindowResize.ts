import { onMount } from '@pyreon/core'
import { isClient, signal } from '@pyreon/reactivity'
import { _browserSignal, _lasting } from '@pyreon/reactivity/internal'

export interface WindowSize {
  width: number
  height: number
}

export interface UseWindowResizeOptions {
  /** Milliseconds to wait after the last resize event (default `200`). */
  debounceMs?: number
}

/**
 * Track window dimensions reactively with debouncing.
 * Fires once after resize stops — guarantees the final dimensions.
 */
export function useWindowResize({ debounceMs = 200 }: UseWindowResizeOptions = {}): () => WindowSize {
  return _lasting(useWindowResize, debounceMs, makeWindowResize)
}

function makeWindowResize(debounceMs: () => number): () => WindowSize {
  const onServer: WindowSize = { width: 0, height: 0 }
  const size = _browserSignal(
    signal(isClient ? { width: window.innerWidth, height: window.innerHeight } : onServer),
    onServer,
  )

  // Define listener inside `onMount` so the `window` reference is
  // co-located with its registration (both run only in the browser).
  // `onMount`'s return cleanup replaces the separate `onUnmount` call
  // and keeps `onResize` in closure for `removeEventListener`.
  onMount(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const update = () => {
      const { width, height } = size.peek()
      if (width !== window.innerWidth || height !== window.innerHeight) {
        size.set({ width: window.innerWidth, height: window.innerHeight })
      }
    }
    // Sync once in case the window was resized between setup and mount.
    update()
    const onResize = () => {
      if (timer !== undefined) clearTimeout(timer)
      timer = setTimeout(() => {
        timer = undefined
        update()
      }, debounceMs())
    }
    window.addEventListener('resize', onResize)
    return () => {
      window.removeEventListener('resize', onResize)
      if (timer !== undefined) clearTimeout(timer)
    }
  })

  return size
}
