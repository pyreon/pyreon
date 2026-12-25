import { nativeCompat } from './compat-marker'
import type { Props, VNode, VNodeChild, VNodeChildAtom } from './types'
import { _isVNode } from './vnode-mark'

// ─── Show ─────────────────────────────────────────────────────────────────────

export interface ShowProps extends Props {
  /**
   * Truthy condition. Accepts a value or an accessor.
   *
   * Use an accessor (`() => signal()`) for reactive conditions.
   * Bare values are accepted for static cases and as a defensive normalization
   * for cases where the compiler's signal auto-call has already invoked
   * a signal at the prop site (e.g. `when={mySignal}` becomes `when={mySignal()}`).
   */
  when: unknown | (() => unknown)
  fallback?: VNodeChild
  children?: VNodeChild
}

// Normalize a value-or-accessor `when` into a single accessor.
// Same shape used by Match — kept inline (one branch) to stay zero-cost.
function callWhen(when: unknown): unknown {
  return typeof when === 'function' ? (when as () => unknown)() : when
}

/**
 * Conditionally render children based on a reactive condition.
 *
 * @example
 * h(Show, { when: () => isLoggedIn() },
 *   h(Dashboard, null)
 * )
 *
 * // With fallback:
 * h(Show, { when: () => user(), fallback: h(Login, null) },
 *   h(Dashboard, null)
 * )
 */
function Show(props: ShowProps): VNode | null {
  // Returns a reactive accessor; the renderer unwraps it at mount time.
  return ((): VNodeChildAtom =>
    (callWhen(props.when)
      ? (props.children ?? null)
      : (props.fallback ?? null)) as VNodeChildAtom) as unknown as VNode
}

// ─── Switch / Match ───────────────────────────────────────────────────────────

export interface MatchProps extends Props {
  /** Truthy condition. Accepts a value or an accessor — see {@link ShowProps.when}. */
  when: unknown | (() => unknown)
  children?: VNodeChild
}

/**
 * A branch inside `<Switch>`. Renders when `when()` is truthy.
 * Must be used as a direct child of `Switch`.
 *
 * `Match` acts as a pure type/identity marker — Switch identifies it by checking
 * `vnode.type === Match` rather than by the runtime return value.
 */
function Match(_props: MatchProps): VNode | null {
  // Match is never mounted directly — Switch inspects Match VNodes by type identity.
  return null
}

export interface SwitchProps extends Props {
  /** Rendered when no Match branch is truthy. */
  fallback?: VNodeChild
  children?: VNodeChild | VNodeChild[]
}

/**
 * Multi-branch conditional rendering. Evaluates each `Match` child in order,
 * renders the first whose `when()` is truthy, or `fallback` if none match.
 *
 * @example
 * h(Switch, { fallback: h("p", null, "404") },
 *   h(Match, { when: () => route() === "/" }, h(Home, null)),
 *   h(Match, { when: () => route() === "/about" }, h(About, null)),
 * )
 */
function isMatchVNode(branch: VNodeChild): branch is VNode {
  return _isVNode(branch) && branch.type === Match
}

function resolveMatchChildren(matchVNode: VNode): VNodeChildAtom {
  if (matchVNode.children.length === 0) {
    return ((matchVNode.props as unknown as MatchProps).children ?? null) as VNodeChildAtom
  }
  if (matchVNode.children.length === 1) return matchVNode.children[0] as VNodeChildAtom
  return matchVNode.children as unknown as VNodeChildAtom
}

function normalizeBranches(children: SwitchProps['children']): VNodeChild[] {
  if (Array.isArray(children)) return children
  if (children != null) return [children]
  return []
}

function Switch(props: SwitchProps): VNode | null {
  // Returns a reactive accessor; the renderer unwraps it at mount time.
  return ((): VNodeChildAtom => {
    const branches = normalizeBranches(props.children)

    for (const branch of branches) {
      if (!isMatchVNode(branch)) continue
      const matchProps = branch.props as unknown as MatchProps
      if (callWhen(matchProps.when)) return resolveMatchChildren(branch)
    }

    return (props.fallback ?? null) as VNodeChildAtom
  }) as unknown as VNode
}

// Marked so that a compat app keeps what they show: wrapped, each of them would
// run again with its parent and mount its children anew. PURE and a new binding,
// because a bare `nativeCompat(X)` call cannot be dropped from a bundle.
const _Show = /* @__PURE__ */ nativeCompat(Show)
const _Switch = /* @__PURE__ */ nativeCompat(Switch)
const _Match = /* @__PURE__ */ nativeCompat(Match)

export { _Match as Match, _Show as Show, _Switch as Switch }

// Keep MatchSymbol export for any code that was using it
export const MatchSymbol: unique symbol = Symbol('pyreon.Match')
