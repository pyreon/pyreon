import { lockScroll, onUnmount } from '@pyreon/core'
import { _lasting } from '@pyreon/reactivity/internal'

/**
 * Lock page scroll. Returns `lock` / `unlock` for this caller's one hold.
 *
 * The hold goes through `lockScroll` from `@pyreon/core` — the ONE page lock
 * shared with `@pyreon/elements` `useOverlay({ type: 'modal' })` — so locks
 * taken by different packages count together and the last release restores
 * the page's previous inline styles. Released automatically on unmount, and
 * `lock()` does nothing from then on.
 */
export function useScrollLock(): { lock: () => void; unlock: () => void } {
  return _lasting(useScrollLock, null, () => {
    let release: (() => void) | null = null
    let isGone = false

    const lock = () => {
      if (release || isGone) return
      release = lockScroll()
    }

    const unlock = () => {
      if (!release) return
      const r = release
      release = null
      r()
    }

    onUnmount(() => {
      isGone = true
      unlock()
    })

    return { lock, unlock }
  })
}
