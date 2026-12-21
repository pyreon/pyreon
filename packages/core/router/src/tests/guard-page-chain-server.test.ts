// @vitest-environment node
/**
 * #5114 round 4, the server half of `_guard-page-chain-cases.ts`: the initial
 * navigation of a request. The browser half (`guard-page-chain-client.test.ts`)
 * expects the same of a `push`.
 */
import { guardNotFoundPages } from '../guard-not-found'
import { isNotFoundError } from '../not-found'
import { getRedirectInfo } from '../redirect'
import { createRouter } from '../router'
import { preloadRoute } from '../server-loaders'
import type { RouterInstance } from '../types'
import { CASES, type Run } from './_guard-page-chain-cases'

describe("a guard's not-found page runs its whole chain from a clean state (server)", () => {
  for (const c of CASES) {
    it(c.name, async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      const run: Run = { session: {}, steps: [] }
      const onDenial = (): void => {
        run.steps.push('reset')
        run.session = {}
      }
      const router = createRouter({ routes: c.routes(run), url: c.url, mode: 'history', guardNotFound: guardNotFoundPages({ onDenial }) }) as unknown as RouterInstance
      for (const g of c.globals?.(run) ?? []) router.beforeEach(g)
      const err = await preloadRoute(router, c.url).then(
        () => null,
        (e: unknown) => e,
      )
      const { outcome } = c.expected
      if (outcome.kind === 'page') {
        expect(err).toBeNull()
        expect(router._guardNotFound?.at).toBe(outcome.at)
        expect(router._committedMiddlewareData).toEqual(c.expected.data ?? {})
      } else if (outcome.kind === 'redirect') {
        expect(getRedirectInfo(err)?.url).toBe(outcome.target)
      } else {
        expect(isNotFoundError(err)).toBe(true)
        expect(router._guardNotFound).toBeUndefined()
      }
      if (c.expected.session) expect(run.session).toEqual(c.expected.session)
      expect(run.steps).toEqual(c.expected.steps)
      vi.restoreAllMocks()
    })
  }
})
