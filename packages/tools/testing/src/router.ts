/**
 * `@pyreon/testing/router` — a settled router around the tree under test:
 *
 *   const app = await withRouter({ routes, route: '/posts/1' })
 *   render(<App/>, { wrap: [app] })
 *   await app.navigate('/posts/2')
 *
 * Requires the optional peer `@pyreon/router`.
 */
import { h } from '@pyreon/core'
import type { NavigationResult, RouteRecord, Router, RouterOptions } from '@pyreon/router'
import { createRouter, preloadRoute, RouterProvider, RouterView } from '@pyreon/router'
import type { Wrapper } from '@pyreon/testing'

export interface WithRouterOptions {
  /** The route table. Or pass a `router` of your own. */
  routes?: RouteRecord[]
  /** Where the router starts (and has settled when `withRouter` resolves). Default `'/'`; with your own `router`, the URL it is at. */
  route?: string
  /**
   * The router's mode (`createRouter`'s own `mode` type). Default `'memory'`: the router keeps its own entry stack, started at
   * `route`, and never reads or writes the page URL, so one test's navigation cannot leak into the next through `location`.
   * Pass `'hash'` or `'history'` to test code that reads the URL itself. Ignored when `router` is passed.
   */
  mode?: RouterOptions['mode']
  /** Your own router (made with `createRouter`) instead of `routes`. Another `route` than its URL throws. */
  router?: Router
}

export interface WithRouter extends Wrapper {
  /** The live router: guards, `currentRoute()`, everything. */
  router: Router
  /** Navigate and settle: resolves after guards and loaders ran and the DOM committed. */
  navigate: (path: string) => Promise<NavigationResult>
}

/**
 * `<RouterProvider>` with a router that has settled at `route`: its lazy
 * components are loaded and its loaders have run, so `useLoaderData()` has its
 * data on the first render, as on a page the server rendered. Hence the `await`.
 *
 * `render(null, …)` mounts the routes alone (a bare `<RouterView/>`). The
 * router ends with the tree.
 *
 * @example
 *   const app = await withRouter({
 *     routes: [{ path: '/posts/:id', component: Post, loader: fetchPost }],
 *     route: '/posts/1',
 *   })
 *   const { getByText } = render(null, { wrap: [app] })
 *   expectRouter(app.router).toBeAt('/posts/:id')
 *   await app.navigate('/posts/2')
 */
export async function withRouter(options: WithRouterOptions): Promise<WithRouter> {
  const { routes, route, mode = 'memory', router: given } = options
  if (given === undefined && routes === undefined) {
    throw new Error('[Pyreon] withRouter: pass `routes` (or a pre-built `router`).')
  }
  const router =
    given ??
    createRouter({
      routes: routes as RouteRecord[],
      url: route ?? '/',
      mode,
      ...(mode === 'memory' ? { initialEntries: [route ?? '/'] } : {}),
    })

  // The SSR-handler contract: resolve lazy components into the cache AND run
  // the matched chain's loaders BEFORE the synchronous mount, so the first
  // render shows final content. See `.agents/guides/internals/README.md` "SSR"
  // (resolve lazy route components before rendering).
  // A router the test brought settles at the URL it is at.
  await preloadRoute(router, route ?? (router as unknown as { _currentPath: { peek(): string } })._currentPath.peek())

  const wrap: Wrapper = (children) => h(RouterProvider, { router }, children ?? h(RouterView, {}))

  return Object.assign(wrap, { router, navigate: (path: string) => router.push(path) })
}

// ─── expectRouter ───────────────────────────────────────────────────────────

export interface RouterAssertions {
  /**
   * Assert the router's current route. `expected` matches either the CONCRETE
   * path (`'/posts/1'`) or any matched record's PATTERN (`'/posts/:id'`).
   */
  toBeAt(expected: string): void
  /** Negative form of `toBeAt`. */
  notToBeAt(expected: string): void
}

/**
 * Fluent assertions over a router's current route (same convention as
 * `expectSignal` / `expectForm`).
 *
 * @example
 *   expectRouter(router).toBeAt('/posts/:id')  // pattern form
 *   expectRouter(router).toBeAt('/posts/1')    // concrete form
 */
export function expectRouter(router: Router): RouterAssertions {
  const isAt = (expected: string): boolean => {
    const current = router.currentRoute()
    if (current.path === expected) return true
    return current.matched.some((record) => record.path === expected)
  }
  const describe = (): string => {
    const current = router.currentRoute()
    const patterns = current.matched.map((r) => r.path).join(' → ')
    return `path "${current.path}"${patterns ? ` (matched: ${patterns})` : ' (no route matched)'}`
  }
  return {
    toBeAt(expected) {
      if (!isAt(expected)) {
        throw new Error(`[Pyreon] expectRouter: expected router to be at "${expected}", but it is at ${describe()}`)
      }
    },
    notToBeAt(expected) {
      if (isAt(expected)) {
        throw new Error(`[Pyreon] expectRouter: expected router NOT to be at "${expected}", but it is (${describe()})`)
      }
    },
  }
}
