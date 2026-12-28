/**
 * `globalThis.__PYREON_ROUTER_LOADERS__` — the compile-time flag that lets a
 * build drop the loader engine. In a real bundle it is a `define`, folded to a
 * literal; here the global is set directly, which exercises the same two
 * guards at runtime. The bundle-level half (the engine really leaving the
 * output) is locked in @pyreon/zero, which is the build that defines it.
 */
import { resetScope } from '@pyreon/reactivity'
import { lazy } from '../lazy'
import { hydrateLoaderData } from '../loader'
import { notFound } from '../not-found'
import { createRouter } from '../router'
import type { RouteRecord, RouterInstance } from '../types'

const flag = globalThis as { __PYREON_ROUTER_LOADERS__?: boolean }
const Page = () => null

afterEach(() => {
  delete flag.__PYREON_ROUTER_LOADERS__
})

function setup() {
  const loader = vi.fn(async () => 'data')
  const routes: RouteRecord[] = [
    { path: '/', component: Page },
    { path: '/a', component: Page, loader },
  ]
  const router = createRouter({ routes, url: '/' }) as RouterInstance

  return { router, loader, routes }
}

describe('__PYREON_ROUTER_LOADERS__', () => {
  it('runs loaders when the flag is unset (every app that does not define it)', async () => {
    const { router, loader, routes } = setup()
    expect(await router.push('/a')).toBe('committed')
    expect(loader).toHaveBeenCalledTimes(1)
    expect(router._loaderData.get(routes[1]!)).toBe('data')
  })

  it('runs loaders when the flag is true', async () => {
    flag.__PYREON_ROUTER_LOADERS__ = true
    const { router, loader } = setup()
    await router.push('/a')
    expect(loader).toHaveBeenCalledTimes(1)
  })

  it('skips the engine entirely when the flag is false — navigation still commits', async () => {
    flag.__PYREON_ROUTER_LOADERS__ = false
    const { router, loader, routes } = setup()
    expect(await router.push('/a')).toBe('committed')
    expect(loader).not.toHaveBeenCalled()
    expect(router._loaderData.has(routes[1]!)).toBe(false)
    // The prefetch/Link path is guarded too.
    expect(await router._executeLoader(routes[1]!, { params: {}, query: {} } as never, router.currentRoute())).toBe(
      undefined,
    )
    expect(loader).not.toHaveBeenCalled()
  })

  it('has nothing to load again or to forget when the flag is false', async () => {
    flag.__PYREON_ROUTER_LOADERS__ = false
    const { router, loader } = setup()
    await router.push('/a')
    await expect(router.revalidate()).resolves.toBeUndefined()
    expect(() => router.invalidateLoader()).not.toThrow()
    expect(() => router.invalidateLoader('/a:{}')).not.toThrow()
    expect(loader).not.toHaveBeenCalled()
    expect(router.currentRoute().path).toBe('/a')
  })

  it('still asks the guards of the first page when `revalidate()` comes first', async () => {
    flag.__PYREON_ROUTER_LOADERS__ = false
    const guard = vi.fn(() => true)
    const router = createRouter({ routes: [{ path: '/', component: Page, beforeEnter: guard }], url: '/' })
    await router.revalidate()
    await router.isReady()
    expect(guard).toHaveBeenCalledTimes(1)
  })

  it.each(['a guard', 'the code of the page'])('shows no page when the user signs out while %s is awaited and the flag is false', async (step) => {
    flag.__PYREON_ROUTER_LOADERS__ = false
    let go!: () => void
    const awaited = new Promise<void>((resolve) => (go = resolve))
    const routes: RouteRecord[] =
      step === 'a guard'
        ? [{ path: '/', component: Page }, { path: '/a', component: Page, beforeEnter: () => awaited.then(() => true) }]
        : [{ path: '/', component: Page }, { path: '/a', component: lazy(() => awaited.then(() => ({ default: Page }))) }]
    const router = createRouter({ routes, url: '/' })
    await router.isReady()
    const navigation = router.push('/a')
    await resetScope('user')
    go()

    expect(await navigation).toBe('superseded')
    expect(router.currentRoute().path).toBe('/')
  })

  it("takes over a guard's `notFound()` page of the server when the flag is false", () => {
    flag.__PYREON_ROUTER_LOADERS__ = false
    const Missing = () => null
    const routes: RouteRecord[] = [
      { path: '/', component: Page, notFoundComponent: Missing, beforeEnter: () => notFound() },
    ]
    const router = createRouter({ routes, url: '/' }) as RouterInstance
    expect(hydrateLoaderData(router, { __pyreonNotFound: '/' })).toBe(true)
    expect(router._guardNotFound?.at).toBe('/')
    expect(router._loaderNotFound?.peek()).toBe('/')
    // What is no data of the server is refused as before.
    expect(hydrateLoaderData(router, null)).toBe(false)
  })
})
