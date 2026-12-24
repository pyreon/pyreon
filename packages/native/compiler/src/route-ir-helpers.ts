// Shared route-IR helpers — consumed by BOTH emit-swift.ts and
// emit-kotlin.ts so iOS + Android resolve route redirects identically.
//
// Phase 3 (native router parity) introduces static per-route redirects.
// A redirect-only route (`{ path: '/', redirect: '/home' }`) carries no
// component of its own; the native emit treats it as a COMPILE-TIME ALIAS
// — the dispatch branch for the source path renders the redirect target's
// component directly. No router-runtime push, fully verifiable via
// swiftc/kotlinc.
//
// Keeping the resolution logic in ONE place is deliberate: the codebase
// prioritizes Swift⇄Kotlin lockstep, and a duplicated resolver is exactly
// the kind of thing that silently drifts.

import { typeIsOptional, unwrapOptionalType } from './infer-type'
import type { ComponentIR, ExprIR, RouteGuardIR, RouteIR, StructIR, TypeIR } from './types'

/**
 * What a route's branch binds: the path on screen and its params. A guard written as an expression, a loader and a page
 * are emitted inside that branch and may read the component's own names, so these are spelled as no component spells one.
 */
export const ROUTE_PATH = '__pyreonPath'
export const ROUTE_PARAMS = '__pyreonParams'

/**
 * True when `route` is a bare whole-route catch-all wildcard (`*` or
 * `(.*)`, mirroring @pyreon/router's `compileRoute` wildcard test). The
 * emitters render its component as the dispatch ELSE-branch (the fallback
 * for any unmatched path) rather than as a path-equality branch — a literal
 * `path == "*"` would only ever match the literal string "*". This is the
 * canonical 404-page route: `{ path: '*', component: NotFoundPage }`.
 */
export function isWildcardRoute(route: RouteIR): boolean {
  return route.path === '*' || route.path === '(.*)'
}

/**
 * Phase 3 (nested routes) — a single flattened render entry: a full path and
 * the component to render there, plus the ancestor LAYOUT chain that wraps it
 * (outermost-first). The native emit dispatches `path == fullPath` and renders
 * the component wrapped in each layout via a content-closure
 * (`Outer { Inner { Leaf() } }`).
 */
export interface FlatRouteEntry {
  /** Full joined path, e.g. `/app/dashboard`. */
  path: string
  /** Component rendered at this path (a leaf page, or a layout's own index). */
  component: ExprIR
  /**
   * Ancestor layout components, OUTERMOST-FIRST, that wrap `component`. Empty
   * for a top-level (non-nested) route. Each entry is a layout whose body
   * carries a `<RouterView />` slot the next entry fills.
   */
  layoutChain: ExprIR[]
  /** The guards this path renders behind: every ancestor's `beforeEnter`, outermost first, then the route's own. */
  guards: RouteGuardIR[]
  /** True when the source route was a `:param`-bearing pattern. */
  isPattern: boolean
  /** The route's `loader`, carried so the nested dispatch wraps it exactly as the flat one does. */
  loader?: ExprIR
  /** True when that loader reads `ctx.params.*`, so the branch must bind `params`. */
  loaderUsesParams?: boolean
  /**
   * Set on a redirect ALIAS: the path of the route this one redirects to. The branch renders that route's component in
   * its layout chain, behind its guards, which judge THIS path — the web runs them on the redirect's target.
   */
  redirectTo?: string
}

/**
 * Join a parent path with a child's (possibly relative) path segment.
 * Mirrors `@pyreon/router`'s fs-router nested-path handling: a child whose
 * path already starts with `/` is ALREADY-ABSOLUTE (used verbatim); otherwise
 * it's a relative segment concatenated onto the parent. Empty segments are
 * collapsed so `/app` + `dashboard` → `/app/dashboard` and `/` + `x` → `/x`.
 */
export function joinRoutePath(parent: string, child: string): string {
  if (child.startsWith('/')) return child // already-absolute child
  const segs = [
    ...parent.split('/').filter(Boolean),
    ...child.split('/').filter(Boolean),
  ]
  return '/' + segs.join('/')
}

/** What a path renders: a page, or the page another route has. */
type Slot = FlatRouteEntry | { path: string; redirect: string }

const isRedirect = (slot: Slot): slot is { path: string; redirect: string } => 'redirect' in slot

/** One spelling per path, whatever slashes surround it: `/app`, `app` and `/app/` are one route. */
const pathKey = (path: string): string => path.split('/').filter(Boolean).join('/')

/** The parameters a page's path gives it; none when another route redirects to the page, whose own path is fixed. */
const givenParams = (entry: FlatRouteEntry): string[] =>
  entry.redirectTo === undefined ? entry.path.split('/').flatMap((segment) => /^:(\w+)/.exec(segment)?.[1] ?? []) : []

/** The `params` a routed component (a page, or a layout around it) takes. */
export interface RoutedParams {
  /** The argument as it is written; undefined for a component that takes none. */
  readonly arg: string | undefined
  /** Whether it reads the matched path (`ROUTE_PARAMS`), so the branch must bind it. */
  readonly fromMatch: boolean
}

/** A component's typed `params`; `'opaque'` for one that takes the path's own map (`Record<string, string>`). */
export type DeclaredParams = { readonly typeName: string; readonly fields: readonly { name: string; type: TypeIR }[] } | 'opaque'

/** A path holds text: a field is that text, or the number or boolean it spells, and may be absent when it is optional. */
const readsFromPath = (type: TypeIR): boolean => ['string', 'number', 'boolean'].includes(unwrapOptionalType(type).kind)

/** The `params` a component declares, undefined when it takes none. `nameOf` names an inline shape as its file does. */
export function declaredParams(component: ComponentIR, structs: readonly StructIR[], nameOf: (type: TypeIR) => string): DeclaredParams | undefined {
  const type = component.props.find((p) => p.name === 'params')?.type
  if (type === undefined) return undefined
  const struct = type.kind === 'typeRef' ? structs.find((s) => s.name === type.name) : undefined
  const fields = struct?.fields ?? (type.kind === 'object' ? type.fields : undefined)

  return fields === undefined ? 'opaque' : { typeName: struct?.name ?? nameOf(type), fields }
}

/** What a target writes the argument with. */
export interface ParamsSpelling {
  readonly info: DeclaredParams | undefined
  /** Whether the component's declaration is known, so that no `info` means no `params`. */
  readonly known: boolean
  readonly none: string
  readonly struct: (typeName: string, fields: readonly { name: string; value: string }[]) => string
  readonly field: (f: { name: string; type: TypeIR }) => string
  readonly missing: (type: TypeIR) => string
  readonly warn: (message: string) => void
}

/** The one rule for a routed component's `params`, on both targets: each declared field comes from the path. */
export function routedParams(component: ExprIR, entry: FlatRouteEntry, spell: ParamsSpelling): RoutedParams {
  const raw: RoutedParams = entry.isPattern ? { arg: ROUTE_PARAMS, fromMatch: true } : { arg: undefined, fromMatch: false }
  const { info } = spell
  if (info === undefined) return spell.known || entry.layoutChain.includes(component) ? { arg: undefined, fromMatch: false } : raw
  if (info === 'opaque') return entry.isPattern ? raw : { arg: spell.none, fromMatch: false }
  const given = givenParams(entry)
  const name = component.kind === 'identifier' ? component.name : 'its component'
  const unreadable = info.fields.find((f) => !readsFromPath(f.type))
  if (unreadable !== undefined) {
    spell.warn(
      `route "${entry.path}": \`${name}\` declares \`params.${unreadable.name}\` with a type a path cannot hold, so the native build fails. A path parameter is text: declare it as \`string\`, \`number\` or \`boolean\` (optional for \`:${unreadable.name}?\`), and convert it in the component.`,
    )

    return entry.isPattern ? raw : { arg: spell.none, fromMatch: false }
  }
  const fields = info.fields.map((f) => {
    if (given.includes(f.name)) return { name: f.name, value: spell.field(f) }
    // Absent on the web too.
    if (typeIsOptional(f.type)) return { name: f.name, value: spell.missing(f.type) }
    spell.warn(
      `route "${entry.redirectTo ?? entry.path}": \`${name}\` reads \`params.${f.name}\`, which this path does not have. It is empty on iOS/Android, where the web gives \`undefined\`. Declare the parameter in the path, or leave it out of \`params\`.`,
    )

    return { name: f.name, value: spell.missing(f.type) }
  })

  return { arg: spell.struct(info.typeName, fields), fromMatch: fields.length > 0 && info.fields.some((f) => given.includes(f.name)) }
}

/** Whether a branch must bind the matched parameters: its page, a layout around it or its loader reads them. */
export function readsParams(entry: FlatRouteEntry, paramsOf: (component: ExprIR) => RoutedParams): boolean {
  return entry.isPattern && (entry.loaderUsesParams === true || [entry.component, ...entry.layoutChain].some((c) => paramsOf(c).fromMatch))
}

/** Whether a path takes parameters (`:id`, `:id?`, `:rest*`). */
const takesParams = (path: string): boolean => path.split('/').some((segment) => segment.startsWith(':'))

/** The web's match order: a path without parameters, then one that starts with a fixed segment, then the rest. */
const matchRank = (path: string): 0 | 1 | 2 => (!takesParams(path) ? 0 : pathKey(path).startsWith(':') ? 2 : 1)

/**
 * The branches of a (possibly nested) route tree, in first-match order, and the wildcard's page. The order is the web
 * router's (`match.ts`: `flattenWalk`, then the static, first-segment and dynamic lookups), so one path is answered by
 * the same route, behind the same guards, on every target: children before their parent (an index child, `path: ''`,
 * stands for the layout's own path), then `matchRank`, declaration order within each. The first wildcard is what every
 * unmatched path renders, wherever it is nested.
 *
 * A route's component wraps its children (`layoutChain`); one without a component only groups them. A redirect is a
 * compile-time ALIAS: its path renders the target's component in the target's layouts, behind the target's guards.
 * `redirect` wins over a `component` on the same route, as on the web.
 */
/** The components a file's own route tables use as layouts: each is emitted with a slot for the page inside it. */
export function layoutNames(components: readonly ComponentIR[]): Set<string> {
  const tables = components.flatMap((c) => c.decls.flatMap((d) => (d.kind === 'router' && d.routes !== undefined ? [d.routes] : [])))
  const layouts = tables.flatMap((routes) => flattenRouteTree(routes).flatMap((entry) => entry.layoutChain))

  return new Set(layouts.flatMap((layout) => (layout.kind === 'identifier' ? [layout.name] : [])))
}

export function flattenRouteTree(routes: readonly RouteIR[]): FlatRouteEntry[] {
  return planRoutes(routes).entries
}

function matchOrder(routes: readonly RouteIR[]): { slots: Slot[]; wildcard: Slot | undefined } {
  const slots: Slot[] = []
  let wildcard: Slot | undefined
  const walk = (nodes: readonly RouteIR[], parentPath: string, layoutChain: ExprIR[], ancestorGuards: readonly RouteGuardIR[]): void => {
    for (const route of nodes) {
      const isWildcard = isWildcardRoute(route)
      const path = isWildcard ? route.path : joinRoutePath(parentPath, route.path)
      const guards = [...ancestorGuards, ...(route.guards ?? [])]
      const inside = route.component === undefined ? layoutChain : [...layoutChain, route.component]
      if (!isWildcard) walk(route.children ?? [], path, inside, guards)
      const slot = slotOf(route, path, layoutChain, guards)
      if (isWildcard) wildcard ??= slot
      else if (slot !== undefined) slots.push(slot)
      if (isWildcard) walk(route.children ?? [], parentPath, inside, guards)
    }
  }
  walk(routes, '', [], [])
  const seen = new Set<string>()
  const reachable = slots.filter(({ path }) => !seen.has(pathKey(path)) && seen.add(pathKey(path)))

  return { slots: ([0, 1, 2] as const).flatMap((rank) => reachable.filter((slot) => matchRank(slot.path) === rank)), wildcard }
}

function slotOf(route: RouteIR, path: string, layoutChain: ExprIR[], guards: RouteGuardIR[]): Slot | undefined {
  if (route.redirect !== undefined) return { path, redirect: route.redirect }
  if (route.component === undefined) return undefined

  return {
    path,
    component: route.component,
    layoutChain,
    guards,
    ...(route.loader !== undefined ? { loader: route.loader } : {}),
    ...(route.loaderUsesParams === true ? { loaderUsesParams: true } : {}),
    isPattern: takesParams(path),
  }
}

/** The page a redirect leads to, through other redirects; undefined for a cycle, or a target no fixed path names. */
function redirectTarget(from: { path: string; redirect: string }, slots: readonly Slot[]): FlatRouteEntry | undefined {
  const seen = new Set<Slot>()
  let at: Slot | undefined = from
  while (at !== undefined && isRedirect(at)) {
    if (seen.has(at)) return undefined
    seen.add(at)
    const key: string = pathKey(at.redirect)
    at = slots.find((slot) => pathKey(slot.path) === key)
  }

  return at?.isPattern === true ? undefined : at
}

function aliasEntry(path: string, target: FlatRouteEntry): FlatRouteEntry {
  return {
    path,
    component: target.component,
    layoutChain: target.layoutChain,
    guards: target.guards,
    ...(target.loader !== undefined ? { loader: target.loader } : {}),
    isPattern: false,
    redirectTo: target.path,
  }
}

/** Everything the emitters need to render one router's table; the same plan drives both targets. */
export interface RoutePlan {
  routes: readonly RouteIR[]
  /** The dispatch branches, in first-match order. */
  entries: FlatRouteEntry[]
  /** The whole-route wildcard: what a path no branch matches renders. */
  fallback?: FlatRouteEntry
  /** The router has `beforeEach` guards, which the router itself runs on the path it is asked for. */
  globalGuards: boolean
  /** The routes the table has no branch for, each with the reason. */
  leftOut: string[]
}

export function planRoutes(routes: readonly RouteIR[], globalGuards = false): RoutePlan {
  const { slots, wildcard } = matchOrder(routes)
  const leftOut: string[] = []
  const entryOf = (slot: Slot): FlatRouteEntry | undefined => {
    if (!isRedirect(slot)) return slot
    const target = redirectTarget(slot, slots)
    if (target !== undefined) return aliasEntry(slot.path, target)
    leftOut.push(
      `Route "${slot.path}" redirects to "${slot.redirect}", which is no route of this router with a fixed path. A native redirect is resolved at compile time, so this one is left out on iOS/Android: the path is answered by another route that matches it, or by none. Redirect to a route's own path.`,
    )

    return undefined
  }
  const plan: RoutePlan = { routes, entries: slots.flatMap((slot) => entryOf(slot) ?? []), globalGuards, leftOut }
  const fallback = wildcard === undefined ? undefined : entryOf(wildcard)
  if (fallback !== undefined) plan.fallback = fallback

  return plan
}

/**
 * The path a router opens on. `/` when a route has it; an app without one opens on its first page. A route that needs
 * params cannot open an app (nothing supplies them at launch), and a wildcard is no page of its own.
 */
export function homePath(plan: RoutePlan): string | undefined {
  if (plan.entries.some((e) => pathKey(e.path) === '') || plan.routes.some((r) => pathKey(r.path) === '')) return '/'

  return plan.routes.find((r) => !takesParams(r.path) && !isWildcardRoute(r))?.path
}

/**
 * The entry a stack OPENS on for the route at `path` (the app's home, a tab's root): a redirect's target rather than
 * its alias, so the page is guarded and loads its data as the route it is. Undefined when the path renders nothing or
 * needs params, which nothing supplies at launch.
 */
export function rootEntry(plan: RoutePlan, path: string): FlatRouteEntry | undefined {
  const at = plan.entries.find((e) => pathKey(e.path) === pathKey(path))
  const entry = at?.redirectTo === undefined ? at : plan.entries.find((e) => e.path === at.redirectTo && e.redirectTo === undefined)

  return entry === undefined || entry.isPattern ? undefined : entry
}

/**
 * Whether a DENIED route may render the wildcard's component instead of the "access denied" text. Not when that page
 * has guards of its own, nor when it is another route's page and the router has global guards: neither has judged it
 * for this navigation.
 */
export function deniedShowsFallback(plan: RoutePlan): boolean {
  const { fallback } = plan

  return fallback !== undefined && fallback.guards.length === 0 && !(fallback.redirectTo !== undefined && plan.globalGuards)
}

/**
 * The path a global guard or hook judges for each path the router is asked for: the redirect's target, as on the web,
 * where the redirect is followed before any guard runs. First match wins, as in the dispatch; a match without `to`
 * stands for itself, and `unmatched` is the wildcard's redirect. Undefined for a table with no redirect.
 */
export function redirectTable(plan: RoutePlan): { rows: { path: string; to?: string }[]; unmatched?: string } | undefined {
  const row = (e: FlatRouteEntry): { path: string; to?: string } =>
    e.redirectTo === undefined ? { path: e.path } : { path: e.path, to: e.redirectTo }
  const unmatched = plan.fallback?.redirectTo
  // What is unmatched depends on every route.
  if (unmatched !== undefined) return { rows: plan.entries.map(row), unmatched }
  const last = plan.entries.findLastIndex((e) => e.redirectTo !== undefined)
  if (last === -1) return undefined
  // Otherwise a route matters only when it can take the path of a redirect that follows it. A fixed path takes one from
  // a pattern alone.
  const ahead = plan.entries.slice(0, last + 1)
  const lastPattern = ahead.findLastIndex((e) => e.redirectTo !== undefined && takesParams(e.path))

  return { rows: ahead.filter((e, i) => e.redirectTo !== undefined || e.isPattern || i < lastPattern).map(row) }
}

/**
 * Everything an emitter could only warn about in a guard, or in a function a guard runs, is a compile error.
 */
export function refuseGuardWarnings(warnings: readonly string[], name?: string): void {
  if (warnings.length === 0) return
  const what = name === undefined || name.startsWith('__pyreonGuard') ? 'a route guard' : `\`${name}\`, which a route guard runs,`
  throw new Error(`[Pyreon] ${what} cannot be lowered to iOS/Android: part of it has no native lowering. ${warnings.join(' ')}`)
}
