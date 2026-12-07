import { computed } from '@pyreon/reactivity'
import type { Props, VNode, VNodeChild, VNodeChildAtom } from './types'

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
  // The VERDICT is a computed: it gates on `Object.is`, so a re-run of `when`
  // that keeps its truthiness notifies nothing downstream and the renderer
  // never re-runs the accessor. The mounted branch (a component's state, an
  // input's value, a multi-child list) is kept until the verdict flips, for
  // every kind of child, and a `signal.trigger()` the children react to keeps
  // its meaning because the renderer's own rules are untouched.
  const on = computed(() => !!callWhen(props.when))
  // Returns a reactive accessor; the renderer unwraps it at mount time.
  return ((): VNodeChildAtom =>
    (on() ? (props.children ?? null) : (props.fallback ?? null)) as VNodeChildAtom) as unknown as VNode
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
  // The verdict is the index of the first truthy `<Match>` (-1 for the
  // fallback), a computed like `<Show>`'s: a re-run that picks the same branch
  // notifies nothing, so that branch stays mounted.
  const picked = computed(() => {
    const branches = normalizeBranches(props.children)
    for (let i = 0; i < branches.length; i++) {
      const branch = branches[i] as VNodeChild
      if (isMatchVNode(branch) && callWhen((branch.props as unknown as MatchProps).when)) return i
    }

    return -1
  })
  // Returns a reactive accessor; the renderer unwraps it at mount time.
  return ((): VNodeChildAtom => {
    const i = picked()

    return (
      i < 0 ? (props.fallback ?? null) : resolveMatchChildren(normalizeBranches(props.children)[i] as VNode)
    ) as VNodeChildAtom
  }) as unknown as VNode
}

// Keep MatchSymbol export for any code that was using it
export const MatchSymbol: unique symbol = Symbol('pyreon.Match')
