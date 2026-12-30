// @vitest-environment node
/**
 * #5114, the server half: when a global guard after the one that denied
 * refuses the not-found page with a cancel (sync or async), the initial
 * navigation keeps the bare denial: no page commits and the preload rejects
 * with the guard's `notFound()`, which the hosts answer with the bare 404
 * (`private, no-store`). A guard that THROWS for the page is the request's
 * error, as on any route (not a silent 404).
 */
// Registers the default chrome a layout-less not-found page renders in.
import '../components'
import { guardNotFoundPages } from '../guard-not-found'
import { isNotFoundError, notFound } from '../not-found'
import { createRouter } from '../router'
import { preloadRoute } from '../server-loaders'
import type { RouterInstance } from '../types'

const Page = () => null
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 1))

const FAILURE = new Error('guard failed')

const refusals: Record<string, () => boolean | Promise<boolean>> = {
  'returns false': () => false,
  'resolves false': async () => (await tick(), false),
  'throws an Error': () => {
    throw FAILURE
  },
  'rejects with an Error': async () => {
    await tick()
    throw FAILURE
  },
}

/** The first global guard denies `/app`; the one after it is asked for the not-found page, and `refuse` answers. */
const render = async (refuse: () => boolean | Promise<boolean>) => {
  const router = createRouter({
    routes: [
      { path: '/app', component: Page },
      { path: '/', component: Page, notFoundComponent: Page },
    ],
    beforeEach: [(to) => (to.path === '/app' ? notFound() : true), (to) => (to.isNotFound === true ? refuse() : true)],
    url: '/app',
    mode: 'history',
    guardNotFound: guardNotFoundPages(),
  }) as unknown as RouterInstance
  const err = await preloadRoute(router, '/app').then(
    () => null,
    (e: unknown) => e,
  )

  return { router, err }
}

afterEach(() => vi.restoreAllMocks())

describe('a later global guard refuses the not-found page (server)', () => {
  for (const [what, refuse] of Object.entries(refusals)) {
    const threw = what.includes('Error')
    it(`${what}: no page commits; the preload rejects with ${threw ? 'the error' : 'the notFound()'}`, async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const { router, err } = await render(refuse)
      expect(router._guardNotFound).toBeUndefined()
      if (threw) expect(err).toBe(FAILURE)
      else expect(isNotFoundError(err)).toBe(true)
    })
  }

  it('the same page whose guards approve commits (the control)', async () => {
    const { router, err } = await render(() => true)
    expect(err).toBeNull()
    expect(router._guardNotFound?.at).toBe('/')
  })
})
