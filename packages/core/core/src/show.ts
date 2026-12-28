import { nativeCompat } from './compat-marker'
import { Fragment } from './h'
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
 * Stands in the `Switch` itself, or there in a list, in a fragment or in an accessor.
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

/** Dev only: what the last search met that can hide a `<Match>`. */
let _passedBy: VNode | null = null

function childrenOf({ children, props }: VNode): VNodeChildAtom {
  if (children.length === 0) return ((props as MatchProps).children ?? null) as VNodeChildAtom
  if (children.length === 1) return children[0] as VNodeChildAtom
  return children as unknown as VNodeChildAtom
}

/**
 * The first `<Match>` in document order whose `when` is truthy. The compiler turns `{tabs.map(…)}` into an accessor, so a
 * `<Match>` can stand in what a function returns, as well as in a list or a fragment.
 */
function findMatch(child: SwitchProps['children']): VNode | undefined {
  if (typeof child === 'function') return findMatch((child as () => VNodeChild)())
  if (Array.isArray(child)) {
    for (const one of child) {
      const match = findMatch(one)
      if (match) return match
    }
  } else if (_isVNode(child as VNodeChild)) {
    const vnode = child as VNode
    if (vnode.type === Match) return callWhen((vnode.props as unknown as MatchProps).when) ? vnode : undefined
    if (vnode.type === Fragment) return findMatch(childrenOf(vnode))
    if (process.env.NODE_ENV !== 'production') _passedBy ??= vnode
  }

  return undefined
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
function Switch(props: SwitchProps): VNode | null {
  let isWarned = false
  // Returns a reactive accessor; the renderer unwraps it at mount time.
  return ((): VNodeChildAtom => {
    _passedBy = null
    const match = findMatch(props.children)
    if (match) return childrenOf(match)
    if (process.env.NODE_ENV !== 'production' && _passedBy && !isWarned) {
      isWarned = true
      const { type } = _passedBy as VNode
      const name = typeof type === 'string' ? type : (type as { name?: string }).name || 'Component'
      console.warn(
        `[Pyreon] <Switch> found no <Match> that applies, and it does not look into <${name}>. It finds a <Match> in a list, ` +
          'a fragment or an accessor, but not in another component or element. For a list, write ' +
          '{items().map((item) => <Match when={…}>…</Match>)}.',
      )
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
