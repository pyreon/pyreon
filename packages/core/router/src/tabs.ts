import { h, onUnmount, provide } from '@pyreon/core'
import type { VNodeChild } from '@pyreon/core'
import { computed, signal, untrack } from '@pyreon/reactivity'
import type { Computed, Signal } from '@pyreon/reactivity'
import { showsError } from './loader-data-store'
import { _readAddress, leftRecords, type MountKeyOf, resolvePage, viewGoes } from './match'
import { type ViewScope, ViewScopeContext, viewScopeOf } from './tab-context'
import type { Leaving, ResolvedRoute, RouteRecord, Router, RouterInstance, RouterTab } from './types'

// The per-tab back-stack engine. It lives behind `routerTabs()` so that only an
// app that calls it carries it: `createRouter` reaches this code through the
// value the app passes as `tabs`, never through an import of its own.

/** A tab's resulting stack (root first) for one navigation of a tab-bar router. */
export interface TabPlan {
  tab: string
  stack: string[]
}

/** What `createRouter` hands the tab engine. @internal */
export interface TabHost {
  routes: RouteRecord[]
  /** The router's trailing-slash normalization. */
  normalize: (path: string) => string
  /** The route that the router shows (reactive), without records while its page is not approved. */
  shown: () => ResolvedRoute
  /** The router's initial path, already normalized. */
  initialPath: string
  /** The history entry's state to restore the stacks from (a reload), or null. */
  historyState: unknown
}

/** The live tab engine of one router. @internal */
export interface TabController {
  /** The active tab's name (reactive). */
  readonly active: Signal<string | undefined>
  /** A history entry's tab + stack, when it is one this router can restore. */
  parseStamp(state: unknown): TabPlan | null
  /** How a programmatic navigation to `path` changes the stacks. */
  plan(path: string, replace: boolean): TabPlan
  /** The active tab and a copy of its stack: what a history entry records. */
  current(): TabPlan
  /** The active tab's stamp for the current history entry. */
  stamp(): Record<string, unknown>
  /** Apply a committed plan. The router calls it inside the batch that moves the path, as its first step. */
  commit(plan: TabPlan, path: string): void
  /** The page of tab `name` is gone, as its opening was refused, or that of every tab (`resetScope()`): it loads again when it is opened. */
  empty(name?: string): void
  /** Add the route records hidden tabs still render, so their loader data survives a commit. */
  keepHidden(activeTab: string, keep: Set<RouteRecord>): void
  /**
   * The records on the screen that go when `tab` shows `to`. A tab keeps its page while another one is selected, so the page of
   * `tab` itself is compared with `to`, whichever tab is active, and nobody is asked because the tab changes. When a view around
   * the tab bar goes, the pages of all tabs go with it. `null`: no tab is on the screen. `at` is the page of the address. Who is
   * in `asked` comes back as the same object.
   */
  leftBy(router: RouterInstance, walk: { tab: string; asked: Set<Leaving> }, at: ResolvedRoute, to: ResolvedRoute, keyOf: MountKeyOf): Leaving[] | null
  /** `[path, plan]` for `selectTab(name)`, `'committed'` when nothing needs to move, `null` for an unknown tab. */
  select(name: string): [string, TabPlan] | 'committed' | null
  stack(name: string): string[]
  route(name: string): ResolvedRoute | undefined
  withTab(name: string, render: () => VNodeChild, router: Router): VNodeChild
}

/** The value `routerTabs()` returns, passed as `createRouter({ tabs })`. */
export interface RouterTabs {
  /** The configured tabs, in order. */
  readonly tabs: readonly RouterTab[]
  /** @internal Called once by `createRouter`. */
  _attach(host: TabHost): TabController
}

/**
 * Per-tab back stacks for a tab-bar app: `createRouter({ routes, tabs:
 * routerTabs([{ name: 'feed', root: '/feed' }, …]) })`. Each tab owns a stack
 * of entries rooted at `root`; `push` / `replace` / `useNavigate()` act on the
 * ACTIVE tab, a path under another tab's root selects that tab and pushes
 * there (the longest root wins), a tab's exact root pops it to the root, and
 * `router.selectTab(name)` switches tabs keeping every stack. Bind a
 * `<Tabs router={router}>` from `@pyreon/primitives` and put a `<RouterView />`
 * in each `<Tab>`.
 *
 * A function rather than a plain array so the tab engine is in the bundle only
 * when an app uses tabs.
 */
export function routerTabs(tabs: RouterTab[]): RouterTabs {
  return { tabs, _attach: (host) => attachTabs(tabs, host) }
}

function pathSegments(path: string): string[] {
  const end = path.search(/[?#]/)
  return _readAddress(end === -1 ? path : path.slice(0, end)).split('/').filter(Boolean)
}

const findTab = (tabs: readonly RouterTab[], name: string | undefined): RouterTab | undefined =>
  name === undefined ? undefined : tabs.find((t) => t.name === name)

/** The tab whose root is the longest segment-prefix of `path`, if any. */
function tabForPath(tabs: readonly RouterTab[], path: string): RouterTab | undefined {
  const ps = pathSegments(path)
  let best: RouterTab | undefined
  let bestLen = -1
  for (const t of tabs) {
    const rs = pathSegments(t.root)
    if (rs.length > ps.length || rs.length <= bestLen) continue
    if (rs.every((seg, i) => seg === ps[i])) {
      best = t
      bestLen = rs.length
    }
  }

  return best
}

const isTabRoot = (t: RouterTab, path: string): boolean =>
  pathSegments(path).join('/') === pathSegments(t.root).join('/')

/** A history entry's tab + stack, when it is one of `tabs` and well formed. */
function parseStamp(tabs: readonly RouterTab[], state: unknown): TabPlan | null {
  if (state === null || typeof state !== 'object') return null
  const st = state as { __pyreonTab?: unknown; __pyreonTabStack?: unknown }
  if (typeof st.__pyreonTab !== 'string' || findTab(tabs, st.__pyreonTab) === undefined) return null
  const stack = st.__pyreonTabStack
  if (!Array.isArray(stack) || stack.length === 0 || !stack.every((e) => typeof e === 'string')) {
    return null
  }

  return { tab: st.__pyreonTab, stack: stack as string[] }
}

/**
 * The starting tab + stack for the initial URL. A reload (or a return to the
 * page) finds its own stamp on the history entry and restores the stack; a
 * fresh deep link selects the tab whose root prefixes it and PUSHES the path
 * onto that tab's root, so Back returns to the tab's root page.
 */
function initialPlan(tabs: readonly RouterTab[], path: string, historyState: unknown): TabPlan {
  const stamped = parseStamp(tabs, historyState)
  if (stamped !== null && stamped.stack[stamped.stack.length - 1] === path) return stamped
  const t = tabForPath(tabs, path) ?? tabs[0]!

  return { tab: t.name, stack: isTabRoot(t, path) ? [path] : [t.root, path] }
}

/** One tab: its stack, and the route that the views in it show. */
interface TabState {
  stack: Signal<string[]>
  route: Computed<ResolvedRoute>
  /** The route it goes on showing while another tab is active; without one, nothing until it is opened again. */
  keep(route?: ResolvedRoute): void
}

/**
 * The tab that is active shows the route of the router, so what a guard or a
 * loader answered counts in it too: its not-found page, its error page. A
 * hidden one keeps the route it had. A tab that has not been opened yet shows
 * nothing: its page loads when the tab is opened.
 */
function tabState(t: RouterTab, initialStack: string[], host: TabHost, active: Signal<string | undefined>): TabState {
  const nothing: ResolvedRoute = { ...resolvePage(t.root, host.routes), matched: [], meta: {} }
  const kept = signal(nothing)

  return {
    stack: signal(initialStack),
    route: computed(() => (active() === t.name ? host.shown() : kept()), { equals: Object.is }),
    keep: (route = nothing) => kept.set(route),
  }
}

function attachTabs(configured: readonly RouterTab[], host: TabHost): TabController {
  const tabs: RouterTab[] = configured.map((t) => ({ name: t.name, root: host.normalize(t.root.normalize('NFC')) }))
  const active = signal<string | undefined>(undefined)
  const states = new Map<string, TabState>()
  /** The tabs whose content is there, hidden or not, and where; one that is drawn twice counts twice. An entry goes with its `RouterTabScope`. */
  const drawn = new Set<TabScope>()
  if (tabs.length > 0) {
    const initial = initialPlan(tabs, host.initialPath, host.historyState)
    for (const t of tabs) {
      if (states.has(t.name)) continue
      states.set(t.name, tabState(t, t.name === initial.tab ? initial.stack : [t.root], host, active))
    }
    active.set(initial.tab)
  }

  return {
    active,
    parseStamp: (state) => parseStamp(tabs, state),

    // - exactly a tab's root → select that tab, pop it to the root;
    // - under ANOTHER tab's root → select that tab, push onto its stack;
    // - otherwise → push onto (or replace the top of) the active tab.
    // The root entry is never replaced: a `replace` on a root-only stack pushes.
    plan(path, replace) {
      const cur = findTab(tabs, active.peek()) ?? tabs[0]!
      const target = tabForPath(tabs, path) ?? cur
      const stack = states.get(target.name)?.stack.peek() ?? [target.root]
      if (isTabRoot(target, path)) return { tab: target.name, stack: [path] }
      if (target.name !== cur.name) return { tab: target.name, stack: [...stack, path] }
      if (replace && stack.length > 1) return { tab: target.name, stack: [...stack.slice(0, -1), path] }

      return { tab: target.name, stack: [...stack, path] }
    },

    current() {
      const tab = active.peek()!

      return { tab, stack: [...(states.get(tab)?.stack.peek() ?? [])] }
    },

    stamp() {
      const tab = active.peek()!

      return { __pyreonTab: tab, __pyreonTabStack: [...(states.get(tab)?.stack.peek() ?? [])] }
    },

    commit(plan, path) {
      const top = plan.stack[plan.stack.length - 1]
      const before = active.peek()!
      if (before !== plan.tab) states.get(before)?.keep(untrack(host.shown))
      states.get(plan.tab)?.stack.set(top === path ? plan.stack : [...plan.stack, path])
      active.set(plan.tab)
    },

    empty(name) {
      for (const [tab, { keep }] of states) if (!name || tab === name) keep()
    },

    keepHidden(activeTab, keep) {
      for (const [name, { route }] of states) {
        if (name !== activeTab) for (const rec of untrack(route).matched) keep.add(rec)
      }
    },

    leftBy(router, { tab, asked }, at, to, keyOf) {
      if (drawn.size === 0) return null
      const bar = Math.min(...[...drawn].map(({ depth }) => depth))
      const around = at.matched.slice(0, bar)
      const isGone = around.some((record, depth) => viewGoes(record, depth, at, to, keyOf))
      const left: Leaving[] = leftRecords(around, at, to, keyOf)
      for (const { tab: name, depth } of drawn) {
        // A name that is no tab of this router shows the page of the address.
        if (!isGone && name !== tab && states.has(name)) continue
        const from = untrack(() => states.get(name)?.route() ?? at)
        const failed = from.matched.findIndex((record) => showsError(router, record, from))
        const there = failed < 0 ? from.matched : from.matched.slice(0, failed)
        const gone = isGone ? there : leftRecords(there, from, to, keyOf)
        for (const record of there.slice(depth)) {
          const isIt = ({ _view }: Leaving): boolean => _view?.record === record && _view.tab === name
          if (!gone.includes(record) || left.some(isIt)) continue
          left.push([...asked].find(isIt) ?? { beforeLeave: record.beforeLeave, _view: { record, tab: name, from } })
        }
      }

      return left
    },

    select(name) {
      if (findTab(tabs, name) === undefined) {
        if (process.env.NODE_ENV !== 'production') {
          console.warn(
            `[Pyreon Router] selectTab(${JSON.stringify(name)}): no tab with that name (configured: ${tabs.map((x) => x.name).join(', ')}).`,
          )
        }

        return null
      }
      const stack = states.get(name)!.stack.peek()
      if (name === active.peek()) {
        // Re-selecting the active tab pops it to its root — the iOS and Android
        // tab-bar convention. Already at the root: nothing to do.
        if (stack.length <= 1) return 'committed'

        return [stack[0]!, { tab: name, stack: [stack[0]!] }]
      }

      // Switching shows the tab's own top entry and keeps its stack.
      return [stack[stack.length - 1]!, { tab: name, stack: [...stack] }]
    },

    stack: (name) => states.get(name)?.stack() ?? [],
    route: (name) => states.get(name)?.route(),
    withTab: (name, render, router) => h(RouterTabScope as never, { tab: name, render, router, drawn }),
  }
}

type TabScope = ViewScope & { tab: string }

const RouterTabScope = (props: {
  tab: string
  render: () => VNodeChild
  router: RouterInstance
  drawn: Set<TabScope>
}): VNodeChild => {
  // A tab's first view sits one level BELOW the views that enclose the tab bar,
  // not at depth 0: `<Tabs router>` inside a root layout route (a zero
  // `_layout.tsx`) would otherwise render `matched[0]` — the layout itself —
  // inside every tab, recursively.
  const { router, tab, drawn } = props
  const around = viewScopeOf(router)
  const scope = { around, ...around, tab }
  provide(ViewScopeContext, scope)
  drawn.add(scope)
  onUnmount(() => {
    drawn.delete(scope)
  })

  return props.render()
}
