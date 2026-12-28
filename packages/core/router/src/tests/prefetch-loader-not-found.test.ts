/**
 * #5261: the router's loader-not-found state holds ONE path, the page on
 * screen's. Prefetching (or preloading) another path whose loader throws
 * `notFound()` must not replace it: the page on screen stays the not-found
 * page, and a page on screen that is not a not-found page does not turn into
 * one. Navigating to the other path runs its loader again and commits its own
 * state. Warming the router's own URL (the server recipe) still writes it.
 * The loader data of a record on screen follows the same rule: `/items/2`
 * shares the record of `/items/1`, and prefetching it does not replace the
 * data on screen. A record not on screen is still stored.
 */
import { hydrateLoaderData, prefetchLoaderData, serializeLoaderData } from '../loader'
import { notFound } from '../not-found'
import { createRouter } from '../router'
import { preloadRoute } from '../server-loaders'
import type { RouteRecord, RouterInstance } from '../types'

const Layout = () => null
const Item = () => null
const NotFoundPage = () => null

/** `/items/:id`: ids starting with `x` do not exist. */
function routes(): RouteRecord[] {
  return [
    {
      path: '/',
      component: Layout,
      notFoundComponent: NotFoundPage,
      children: [
        {
          path: 'items/:id',
          component: Item,
          loader: async ({ params }) => (String(params.id).startsWith('x') ? notFound() : { id: params.id }),
        },
      ],
    },
  ]
}

/** The leaf the router shows: the item page or the not-found page. */
const leaf = (router: RouterInstance): string => {
  const last = router.currentRoute().matched.at(-1)?.component
  return last === Item ? 'item' : last === NotFoundPage ? 'not-found' : 'none'
}

/** The browser on `url`, hydrated from `blob`, components loaded. */
async function hydrated(url: string, blob: Record<string, unknown>): Promise<RouterInstance> {
  window.history.replaceState(null, '', url)
  const router = createRouter({ routes: routes(), mode: 'history' }) as unknown as RouterInstance
  hydrateLoaderData(router, blob)
  await router.preloadComponents(url)

  return router
}

afterEach(() => window.history.replaceState(null, '', '/'))

describe("a prefetch of another path keeps the page on screen's not-found state (#5261)", () => {
  it('a not-found page on screen stays the not-found page', async () => {
    const router = await hydrated('/items/x1', { __pyreonNotFound: true })
    expect(router.currentRoute().isNotFound).toBe(true)
    expect(leaf(router)).toBe('not-found')
    await prefetchLoaderData(router, '/items/x2')
    expect(router.currentRoute().isNotFound).toBe(true)
    expect(leaf(router)).toBe('not-found')
    expect(router._loaderNotFound.peek()).toBe('/items/x1')
  })

  it('a real page on screen does not turn into a not-found page, and stays when a prefetch finds its resource', async () => {
    const router = await hydrated('/items/1', { 'items/:id': { id: '1' } })
    await prefetchLoaderData(router, '/items/x2')
    expect(router.currentRoute().isNotFound).toBeUndefined()
    expect(leaf(router)).toBe('item')
    expect(router._loaderNotFound.peek()).toBeNull()
  })

  it('navigating to the prefetched missing path still shows its not-found page', async () => {
    const router = await hydrated('/items/1', { 'items/:id': { id: '1' } })
    await prefetchLoaderData(router, '/items/x2')
    await router.push('/items/x2')
    expect(router.currentRoute().path).toBe('/items/x2')
    expect(router.currentRoute().isNotFound).toBe(true)
    expect(leaf(router)).toBe('not-found')
  })

  it("the server recipe (prefetch of the router's own URL) still enters the not-found state", async () => {
    const router = createRouter({ routes: routes(), url: '/items/x1', mode: 'history' }) as unknown as RouterInstance
    await prefetchLoaderData(router, '/items/x1')
    expect(router.currentRoute().isNotFound).toBe(true)
    expect(leaf(router)).toBe('not-found')
  })
})

describe("preloadRoute of another path keeps the page on screen's not-found state (#5261)", () => {
  it('another path throws, and the not-found state of the router URL is neither replaced nor cleared', async () => {
    const router = createRouter({ routes: routes(), url: '/items/x1', mode: 'history' }) as unknown as RouterInstance
    await preloadRoute(router, '/items/x1')
    expect(router.currentRoute().isNotFound).toBe(true)
    // Another missing path: not replaced.
    await expect(preloadRoute(router, '/items/x2')).rejects.toThrow('created at a different URL')
    expect(router._loaderNotFound.peek()).toBe('/items/x1')
    // A path that exists: not cleared.
    await expect(preloadRoute(router, '/items/2')).rejects.toThrow('created at a different URL')
    expect(router._loaderNotFound.peek()).toBe('/items/x1')
    expect(router.currentRoute().isNotFound).toBe(true)
    expect(leaf(router)).toBe('not-found')
  })
})

describe("a prefetch of another path keeps the page on screen's loader data (#5261)", () => {
  it('prefetching a sibling page leaves the data on screen, and its navigation still uses the prefetch', async () => {
    let runs = 0
    const tree = routes()
    const item = tree[0]!.children![0]!
    // The sibling's loader opted in to prefetching (the prefetch runs it).
    item.prefetchLoader = true
    item.loader = async ({ params }) => {
      runs++
      return { id: params.id }
    }
    window.history.replaceState(null, '', '/items/1')
    const router = createRouter({ routes: tree, mode: 'history' }) as unknown as RouterInstance
    hydrateLoaderData(router, { 'items/:id': { id: '1' } })
    await router.preloadComponents('/items/1')
    await prefetchLoaderData(router, '/items/2')
    expect(runs).toBe(1)
    expect(serializeLoaderData(router)).toEqual({ 'items/:id': { id: '1' } })
    await router.push('/items/2')
    expect(serializeLoaderData(router)).toEqual({ 'items/:id': { id: '2' } })
    expect(runs).toBe(1)
  })

  it("the server recipe and preloadRoute keep the router URL's data", async () => {
    const router = createRouter({ routes: routes(), url: '/items/1', mode: 'history' }) as unknown as RouterInstance
    await preloadRoute(router, '/items/1')
    expect(serializeLoaderData(router)).toEqual({ 'items/:id': { id: '1' } })
    await expect(preloadRoute(router, '/items/2')).rejects.toThrow('created at a different URL')
    await prefetchLoaderData(router, '/items/3')
    expect(serializeLoaderData(router)).toEqual({ 'items/:id': { id: '1' } })
    const fresh = createRouter({ routes: routes(), url: '/items/4', mode: 'history' }) as unknown as RouterInstance
    await prefetchLoaderData(fresh, '/items/4')
    expect(serializeLoaderData(fresh)).toEqual({ 'items/:id': { id: '4' } })
  })

  it('a record not on screen is still stored when its route opted in', async () => {
    const tree: RouteRecord[] = [
      { path: '/', component: Layout },
      {
        path: '/users/:id',
        component: Item,
        prefetchLoader: true,
        loader: async ({ params }) => ({ id: params.id }),
      },
    ]
    const router = createRouter({ routes: tree, url: '/', mode: 'history' }) as unknown as RouterInstance
    await prefetchLoaderData(router, '/users/7')
    expect(router._loaderData.get(tree[1]!)).toEqual({ id: '7' })
    await prefetchLoaderData(router, '/users/8')
    expect(router._loaderData.get(tree[1]!)).toEqual({ id: '8' })
  })
})
