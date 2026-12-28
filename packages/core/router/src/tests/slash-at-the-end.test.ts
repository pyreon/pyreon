// @vitest-environment node
/**
 * A URL with a slash at its end and the one without are the same page (`trailingSlash`), so a loader or a guard answers
 * for both. With `'ignore'` they are two URLs, and the router keeps them apart.
 */
import { guardNotFoundPages } from '../guard-not-found'
import { prefetchLoaderData, serializeLoaderData } from '../loader'
import { notFound } from '../not-found'
import { createRouter } from '../router'
import { preloadRoute } from '../server-loaders'
import { lazy } from '../lazy'
import type { RouteRecord, RouterInstance, RouterOptions } from '../types'

const Page = () => null
const Missing = () => null

type Slash = NonNullable<RouterOptions['trailingSlash']>

function make(routes: RouteRecord[], url: string, options: Partial<RouterOptions> = {}): RouterInstance {
  return createRouter({ routes, url, mode: 'history', ...options }) as RouterInstance
}

const cases = (['strip', 'add', 'ignore'] as Slash[]).flatMap((trailingSlash) =>
  ['/shop/old', '/shop/old/', '/shop/old?a=1', '/shop/old/?a=1', '/shop/old/#top'].map((url) => ({ trailingSlash, url })),
)

/** /shop, with the not-found page, > old and its loaders. */
const shop = (leaf: Partial<RouteRecord>): RouteRecord[] => [
  { path: '/shop', component: Page, notFoundComponent: Missing, children: [{ path: 'old', component: Page, ...leaf }] },
]

const shown = (router: RouterInstance) => router.currentRoute().matched.at(-1)?.component

describe.each(cases)("$url with trailingSlash: '$trailingSlash'", ({ trailingSlash, url }) => {
  it.each(['loader', 'serverLoader'] as const)('a `notFound()` of its %s shows the not-found page', async (kind) => {
    const router = make(shop({ [kind]: async () => notFound() }), url, { trailingSlash })
    await preloadRoute(router, url)
    expect(router.currentRoute().isNotFound).toBe(true)
    expect(shown(router)).toBe(Missing)
    expect(serializeLoaderData(router)).toEqual({ __pyreonNotFound: true })
  })

  it('a `notFound()` in the prefetch of the page itself shows it too', async () => {
    const router = make(shop({ loader: async () => notFound() }), url, { trailingSlash })
    await prefetchLoaderData(router, url)
    expect(shown(router)).toBe(Missing)
  })

  it('the data of its loaders belongs to the page on screen', async () => {
    const router = make(shop({ loader: async () => 'data' }), url, { trailingSlash })
    await preloadRoute(router, url)
    expect(router.currentRoute().isNotFound).toBeUndefined()
    expect(serializeLoaderData(router)).toEqual({ old: 'data' })
    expect(router._resolve(url).path).toBe(router.currentRoute().path)
  })

  it("a guard's `notFound()` shows the not-found page, and neither the loader nor the code of the route is asked for", async () => {
    const loader = vi.fn(async () => 'data')
    const code = vi.fn(async () => Page)
    const routes = shop({ component: lazy(code), loader, middleware: () => notFound() })
    const router = make(routes, url, { trailingSlash, guardNotFound: guardNotFoundPages() })
    await preloadRoute(router, url)
    expect(shown(router)).toBe(Missing)
    expect(loader).not.toHaveBeenCalled()
    expect(code).not.toHaveBeenCalled()
  })
})
