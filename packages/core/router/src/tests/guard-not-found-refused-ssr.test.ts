// @vitest-environment node
/**
 * #5114 round 2, the server half: when the not-found page's own guards refuse
 * it (a cancel, a thrown error, sync or async, a layout's `beforeEnter` or a
 * global guard), the initial navigation keeps the bare denial: no page
 * commits and the preload rejects with the guard's `notFound()`, which the
 * hosts answer with the bare 404 (`private, no-store`). Before, the cancel
 * won and the server rendered a blank, cacheable 200.
 */
import { guardNotFoundPages } from '../guard-not-found'
import { isNotFoundError, notFound } from '../not-found'
import { createRouter } from '../router'
import { preloadRoute } from '../server-loaders'
import type { RouteRecord, RouterInstance } from '../types'

const Page = () => null
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 1))

const refusals: Record<string, () => boolean | Promise<boolean>> = {
  'returns false': () => false,
  'resolves false': async () => (await tick(), false),
  'throws an Error': () => {
    throw new Error('guard failed')
  },
  'rejects with an Error': async () => {
    await tick()
    throw new Error('guard failed')
  },
}

/** /app (its not-found page) > p/:id, whose middleware denies; `refuse` on /app's beforeEnter, or none. */
const routes = (refuse: (() => boolean | Promise<boolean>) | undefined): RouteRecord[] => [
  {
    path: '/app',
    component: Page,
    notFoundComponent: Page,
    ...(refuse ? { beforeEnter: (to) => (to.isNotFound === true ? refuse() : true) } : {}),
    children: [{ path: 'p/:id', component: Page, middleware: () => notFound() }],
  },
]

afterEach(() => vi.restoreAllMocks())

describe("the not-found page's own guards refuse it (server)", () => {
  for (const [what, refuse] of Object.entries(refusals)) {
    for (const where of ['beforeEnter', 'global'] as const) {
      it(`${where} ${what}: no page commits; the preload rejects with the notFound()`, async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {})
        vi.spyOn(console, 'error').mockImplementation(() => {})
        const router = createRouter({
          routes: routes(where === 'beforeEnter' ? refuse : undefined),
          url: '/app/p/1',
          mode: 'history',
          guardNotFound: guardNotFoundPages(),
        }) as unknown as RouterInstance
        if (where === 'global') router.beforeEach((to) => (to.isNotFound === true ? refuse() : true))
        const err = await preloadRoute(router, '/app/p/1').then(
          () => null,
          (e: unknown) => e,
        )
        expect(router._guardNotFound).toBeUndefined()
        expect(isNotFoundError(err)).toBe(true)
      })
    }
  }

  it('the same page whose guards approve commits (the control)', async () => {
    const router = createRouter({ routes: routes(() => true), url: '/app/p/1', mode: 'history', guardNotFound: guardNotFoundPages() }) as unknown as RouterInstance
    await preloadRoute(router, '/app/p/1')
    expect(router._guardNotFound?.at).toBe('/app')
  })
})
