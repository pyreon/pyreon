import type { NativeItem, VNode } from '@pyreon/core'
import { _createVNode } from '@pyreon/core/internal'
import { _at, _call } from './child-ns'
import { Late } from './late-item'
import { joinRefs } from './teardown'

/** An element without a template that is made by its mount. See `LateItem` in template.ts. */
class LateNode extends Late {
  /** The element of the latest mount. */
  private current: HTMLElement | null = null

  constructor(
    /** The element as it is written, for code that reads a tree and mounts nothing. */
    readonly node: () => VNode,
  ) {
    super(null)
  }

  /** What a mount inserts. */
  t(parent: Node): VNode {
    // What the element's own text and attributes call may build a tag HTML shares with SVG.
    const { type, props, children, key } = _call(_at(parent), this.node)
    const ref = joinRefs<HTMLElement>(props.ref, (el) => {
      this.current = el
    })

    return _createVNode(type, { ...props, ref }, children, key)
  }

  get el(): HTMLElement | null {
    return this.current
  }
}

/**
 * Compiler-emitted: an element of a component's content that ends its attributes with a
 * spread and has no template,
 * `<Show when={user}><p {...user().attrs}>{user().name}</p></Show>`. Its attributes, its
 * spreads and its text are read when it is mounted, in the order they are written and
 * again at each mount, as those of a template are (`_tpl` with flag 1).
 */
export function _lateNode(make: () => VNode): NativeItem {
  return new LateNode(make) as unknown as NativeItem
}
