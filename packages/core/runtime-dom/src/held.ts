import type { WithUsers } from '@pyreon/reactivity/internal'

interface Container {
  _unmount?: (() => void) | undefined
}

/**
 * A mounted page lasts as long as its container, and so has everything it is
 * made of, also when nobody keeps the function `mount()` returned. Without
 * this, what only the page uses (permissions made in a component) can be
 * garbage-collected while the page still shows it, and `resetScope()` finds
 * nothing to clear. Not in a build without users, where nobody clears anything.
 */
export function heldBy(container: Element | ShadowRoot, unmount: () => void): () => void {
  if ((globalThis as WithUsers).__PYREON_USERS__ === false) return unmount
  const holder = container as Container
  const end = (): void => {
    // Not what was mounted here since.
    if (holder._unmount === end) holder._unmount = undefined
    unmount()
  }
  holder._unmount = end

  return end
}
