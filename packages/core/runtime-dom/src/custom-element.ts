import type { Ref, VNode } from '@pyreon/core'
import { _createVNode } from '@pyreon/core/internal'
import { _liveSpread } from './live-spread'
import { applyProp, copyAttrs, EVENT_RE, type SpreadAccessor } from './props'
import { _isHydrationActive } from './hydration-seam'

type Attrs = Record<string, unknown>

/** What an element needs before its content: a child may call a listener while it mounts. */
const isFirst = (name: string): boolean =>
  EVENT_RE.test(name) || name.endsWith('nnerHTML') || name === 'children' || name === 'ref'

/**
 * Compiler-emitted in place of `_liveSpread` for a custom element, `<x-el {...rest}>`.
 * Such an element may answer an attribute by adding content of its own. While the
 * page is hydrated, that would stand among the server's nodes and be taken for them.
 * So each attribute's binding only notes its value until the `ref`, which runs once the
 * content is adopted, writes what is noted. The bindings belong to the element they are
 * for, so an element shown twice has its own ones for each copy.
 *
 * On a fresh mount they are written in front: `connectedCallback` reads them, and a `ref`
 * runs after it.
 */
export function _customSpread(of: VNode): VNode {
  const made = _liveSpread(of)
  if (!_isHydrationActive()) return made

  const props = made.props as Attrs
  /** Name and value of what the copy that is being hydrated waits to write. */
  let noted: Map<string, unknown> | null = null
  const held = (name: string): SpreadAccessor => {
    const accessor: SpreadAccessor = () => {
      const now = props[name]

      return typeof now === 'function' ? now() : now
    }
    accessor._spread = () => {
      const isWritten = (Object.getOwnPropertyDescriptor(props, name)?.value as SpreadAccessor | undefined)?._spread?.()
      // A copy that is mounted after the page was hydrated is a fresh mount, and what a
      // copy noted that threw is not for it.
      noted = _isHydrationActive() ? (noted ?? new Map()) : null
      const mine = noted

      return (now) => {
        const same = isWritten?.(now) === true
        if (mine === null || mine !== noted) return same
        mine.set(name, now)

        return true
      }
    }

    return accessor
  }
  const attrs: Attrs = {}
  for (const name of Object.keys(props)) copyAttrs(attrs, isFirst(name) ? props : { [name]: held(name) }, [name])
  const ref = props.ref as Ref<Element> | ((el: Element | null) => void) | null | undefined
  attrs.ref = (el: Element | null) => {
    if (el) {
      const now = noted
      noted = null
      if (now) for (const [name, value] of now) applyProp(el, name, value)
    }
    if (typeof ref === 'function') ref(el)
    else if (ref) ref.current = el
  }

  return _createVNode(made.type, attrs, made.children, made.key)
}

/**
 * Compiler-emitted for a live attribute that a custom element has by name. The value is
 * worked out in front of the element's content, as on the server; `write` waits for `r()`,
 * which stands behind the content.
 */
export function _afterContent(write: (value: unknown) => void): ((value: unknown) => void) & { r: () => void } {
  let isHeld = true
  let held: unknown
  const set = (value: unknown): void => {
    // A function is called here: its reads belong to the binding that runs now.
    if (isHeld) held = typeof value === 'function' ? value() : value
    else write(value)
  }

  return Object.assign(set, {
    r: () => {
      isHeld = false
      write(held)
    },
  })
}
