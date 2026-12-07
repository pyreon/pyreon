import { runUntracked } from '@pyreon/reactivity'
import type { Props, VNode, VNodeChild, VNodeChildAtom } from './types'

// ─── Gated accessor ───────────────────────────────────────────────────────────

/** Brand on a gated accessor (see `_gated`). `Symbol.for`, so two copies of
 *  `@pyreon/core` in one bundle still recognise each other's accessors. */
const GATED: unique symbol = Symbol.for('pyreon.gated') as never

/**
 * @internal A conditional branch as an accessor that KEEPS its value while the
 * condition's key is unchanged: the accessor every conditional boundary
 * (`<Show>`, a compiled `T ? A : B` / `T && A` adopted by hydration) hands the
 * renderer.
 *
 * Each call reads `key()` (tracked: these reads are the boundary's
 * dependencies) and returns the value it rendered for that key. `render` runs
 * only when the key changes, UNTRACKED: a branch is a value, and the reads it
 * makes belong to the bindings it builds, not to the boundary. So while the key
 * holds, every call returns the SAME object, and the renderer skips the
 * teardown and remount for a branded accessor whose value is unchanged
 * (`mountReactive`'s identity skip). Before, a re-run with the same verdict
 * rebuilt a VNode branch (a component, a self-closing `<input/>`), so an input
 * lost its value and a component re-ran its setup.
 *
 * Holds one value and one key per accessor, released with it: no cache.
 */
export function _gated<K>(key: () => K, render: (k: K) => VNodeChild): () => VNodeChild {
  let last: unknown = GATED
  let value: VNodeChild = null
  const acc = (): VNodeChild => {
    const k = key()
    if (Object.is(k, last)) return value
    const v = runUntracked(() => render(k))
    last = k
    value = v
    return v
  }
  ;(acc as unknown as Record<symbol, true>)[GATED] = true
  return acc
}

/** @internal Is `fn` an accessor built by `_gated`? */
export function _isGated(fn: unknown): boolean {
  return (fn as Record<symbol, unknown> | null)?.[GATED] === true
}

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
export function Show(props: ShowProps): VNode | null {
  // Returns a reactive accessor; the renderer unwraps it at mount time. Gated
  // on the TRUTHINESS of `when`: a re-run that keeps the verdict keeps the
  // mounted branch, whatever kind of child it holds (see `_gated`).
  return _gated(
    () => !!callWhen(props.when),
    (on) => (on ? (props.children ?? null) : (props.fallback ?? null)) as VNodeChildAtom,
  ) as unknown as VNode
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
export function Match(_props: MatchProps): VNode | null {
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
  return (
    branch !== null &&
    typeof branch === 'object' &&
    !Array.isArray(branch) &&
    (branch as VNode).type === Match
  )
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

export function Switch(props: SwitchProps): VNode | null {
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

// Keep MatchSymbol export for any code that was using it
export const MatchSymbol: unique symbol = Symbol('pyreon.Match')
