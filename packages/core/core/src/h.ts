import type { ComponentFn, Props, VNode, VNodeChild } from './types'
import { VNODE_MARK } from './vnode-mark'

/**
 * Marker for fragment nodes — renders children without a wrapper element.
 *
 * MUST use `Symbol.for(...)` (global registry, keyed by string), NOT
 * `Symbol(...)` (fresh per evaluation). `h.ts` is inlined into BOTH the
 * main `lib/index.js` and the `lib/jsx-runtime.js` published bundles —
 * each bundle's evaluation of a bare `Symbol(...)` would produce a
 * DISTINCT Symbol identity. JSX `<>` compiles to `jsx(Fragment, ...)` and
 * resolves to jsx-runtime's identity; `runtime-server` checks
 * `vnode.type === Fragment` against the main-entry identity. Mismatch
 * fell through to `renderElement` and crashed SSG with
 * `TypeError: Cannot convert a Symbol value to a string`.
 * `Symbol.for()` keys by string in a global registry shared across all
 * bundle evaluations — same identity everywhere.
 *
 * The call signature in its type exists for TypeScript only, which accepts a
 * value as a JSX tag (`<Fragment key={id}>`) only when it can read the props
 * from one; `key` comes from `JSX.IntrinsicAttributes`. The type is written out
 * with public names: a library that exports an object with `Fragment` in it gets
 * a declaration file only when TypeScript can name every part.
 */
export const Fragment = Symbol.for('Pyreon.Fragment') as symbol & ComponentFn<{ children?: VNodeChild }>

/**
 * Hyperscript function — the compiled output of JSX.
 * `<div class="x">hello</div>` → `h("div", { class: "x" }, "hello")`
 *
 * Generic on P so TypeScript validates props match the component's signature
 * at the call site, then stores the result in the loosely-typed VNode.
 */
/** Shared empty props sentinel — identity-checked in mountElement to skip applyProps. */
export const EMPTY_PROPS: Props = {} as Props

/** Makes `children` optional in P (if present) so it can be passed as rest args to h(). */
type PropsWithOptionalChildren<P extends object> = Omit<P, 'children'> &
  ('children' extends keyof P ? { children?: P['children'] } : unknown)

// Overload: component with typed props — children is optional in the props object
// because it can be passed as rest args. Extra keys are allowed via `& Props`.
export function h<P extends object>(
  type: ComponentFn<P>,
  props: (PropsWithOptionalChildren<P> & Props) | null,
  ...children: VNodeChild[]
): VNode
// Overload: intrinsic element, symbol, generic/dynamic component, or mixed union
export function h(
  type: string | ((p: any) => VNodeChild) | symbol,
  props: Props | null,
  ...children: VNodeChild[]
): VNode
export function h<P extends object>(
  type: string | ComponentFn<P> | symbol,
  props: P | null,
  ...children: VNodeChild[]
): VNode {
  const p = (props ?? EMPTY_PROPS) as Props
  // The literal of `_createVNode`, written out: `h()` is the hot path, and a
  // literal with the same keys in the same order has the same hidden class.
  return {
    type: type as string | ComponentFn | symbol,
    props: p,
    children: normalizeChildren(children),
    key: (p.key as string | number | null | undefined) ?? null,
    $$pyreon: VNODE_MARK,
  }
}

/**
 * A VNode from its parts, for framework code that has them already: `<For>` and
 * `<Portal>` nodes, a clone of a child it was handed. Every VNode the framework
 * makes comes from here or from `h()`, so all of them have one hidden class.
 */
export function _createVNode(
  type: VNode['type'],
  props: Props,
  children: VNodeChild[],
  key: VNode['key'],
): VNode {
  return { type, props, children, key, $$pyreon: VNODE_MARK }
}

function normalizeChildren(children: VNodeChild[]): VNodeChild[] {
  // Fast path: no nested arrays — return as-is without allocating
  for (let i = 0; i < children.length; i++) {
    if (Array.isArray(children[i])) {
      return flattenChildren(children)
    }
  }
  return children
}

function flattenChildren(children: VNodeChild[]): VNodeChild[] {
  const result: VNodeChild[] = []
  for (const child of children) {
    if (Array.isArray(child)) {
      result.push(...flattenChildren(child as VNodeChild[]))
    } else {
      result.push(child)
    }
  }
  return result
}
