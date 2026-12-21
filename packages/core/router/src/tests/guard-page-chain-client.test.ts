/**
 * #5114 round 4, the browser half of `_guard-page-chain-cases.ts`: a `push`
 * from `/home`. The server half (`guard-page-chain-server.test.ts`) expects
 * the same of a request's initial navigation.
 */
import { guardNotFoundPages } from '../guard-not-found'
import { createRouter } from '../router'
import type { RouterInstance } from '../types'
import { CASES, type Run } from './_guard-page-chain-cases'

afterEach(() => {
  vi.restoreAllMocks()
  window.history.replaceState(null, '', '/')
})

describe("a guard's not-found page runs its whole chain from a clean state (browser)", () => {
  for (const c of CASES) {
    it(c.name, async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      const run: Run = { session: {}, steps: [] }
      const onDenial = (): void => {
        run.steps.push('reset')
        run.session = {}
      }
      window.history.replaceState(null, '', '/home')
      const router = createRouter({ routes: c.routes(run), mode: 'history', guardNotFound: guardNotFoundPages({ onDenial }) }) as unknown as RouterInstance
      for (const g of c.globals?.(run) ?? []) router.beforeEach(g)
      await router.preloadComponents('/home')
      run.steps.length = 0
      run.session = {}
      const result = await router.push(c.url)
      const { outcome } = c.expected
      if (outcome.kind === 'page') {
        expect(result).toBe('committed')
        expect(router.currentRoute().path).toBe(c.url)
        expect(router.currentRoute().isNotFound).toBe(true)
        expect(router._guardNotFound?.at).toBe(outcome.at)
        expect(router._committedMiddlewareData).toEqual(c.expected.data ?? {})
      } else if (outcome.kind === 'redirect') {
        expect(router.currentRoute().path).toBe(outcome.target)
      } else {
        expect(result).toBe('cancelled')
        expect(router.currentRoute().path).toBe('/home')
      }
      if (c.expected.session) expect(run.session).toEqual(c.expected.session)
      expect(run.steps).toEqual(c.expected.steps)
    })
  }
})
