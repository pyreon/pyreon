/** The roots of the React and the Preact layer: a tree that later calls render again in place. */
import type { VNodeChild } from '@pyreon/core'
import { _createVNode } from '@pyreon/core/internal'
import { compatComponent, type CompatInstance, flushCompat } from './compat-instance'

/** The object `createRoot` / `hydrateRoot` return. */
export interface Root {
  render: (element: VNodeChild) => void
  unmount: () => void
}

/**
 * A root is a component that shows what it was last asked to render. `start`
 * mounts or hydrates it: at once with `first`, at the first `render` without.
 */
export function rootOf(start: (view: VNodeChild) => () => void, first?: { view: VNodeChild }): Root {
  let shown = first?.view
  let instance: CompatInstance | null = null
  const App = compatComponent((x) => {
    instance = x

    return shown
  })
  const open = (): (() => void) => start(_createVNode(App, {}, [], null))
  let stop = first ? open() : null

  return {
    render(element) {
      shown = element
      if (stop) instance?.scheduleRerender()
      else stop = open()
    },
    unmount() {
      stop?.()
      stop = null
    },
  }
}

// Keyed weakly by the container: an entry lives as long as the element does,
// or until `endRootOf`.
const roots = new WeakMap<Element, Root>()

/** `render(element, container)`: done when it returns. The same container again updates its tree. */
export function renderInto(container: Element, element: VNodeChild, open: () => Root): void {
  const root = roots.get(container) ?? open()
  roots.set(container, root)
  root.render(element)
  flushCompat()
}

/** `hydrate(element, container)`: takes over the page the server sent. */
export function hydrateInto(container: Element, element: VNodeChild, open: () => Root): void {
  if (roots.has(container)) renderInto(container, element, open)
  else roots.set(container, open())
}

/** Remove what `render` or `hydrate` put into `container`. False: there was nothing. */
export function endRootOf(container: Element): boolean {
  const root = roots.get(container)
  if (!root) return false
  roots.delete(container)
  root.unmount()

  return true
}
