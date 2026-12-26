// @vitest-environment node
import { isServer } from '@pyreon/reactivity'
import { createRouter } from '../router'
import { preloadRoute } from '../server-loaders'
import type { RouterInstance } from '../types'
import { guardCases, routes } from './guards-run-once.cases'

test('runs in a real server environment', () => {
  expect(isServer).toBe(true)
})

guardCases()

test('a request whose first guard removes itself is still refused by the next, and no loader runs', async () => {
  let loaded = 0
  const router = createRouter({ routes: routes({ loader: async () => loaded++ }), url: '/private', mode: 'history' })
  const off = router.beforeEach(async () => {
    await Promise.resolve()
    off()
  })
  router.beforeEach((to) => to.path !== '/private')
  await preloadRoute(router, '/private')
  expect([(router as unknown as RouterInstance)._initialGate(), loaded]).toEqual([true, 0])
})

test('guards that keep adding more fail the request', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const router = createRouter({ routes: routes(), url: '/private', mode: 'history' })
  const installs = (): void => void router.beforeEach(() => void installs())
  installs()
  await expect(preloadRoute(router, '/private')).rejects.toThrow('[Pyreon] The navigation was cancelled')
  expect((router as unknown as RouterInstance)._initialGate()).toBe(true)
  vi.restoreAllMocks()
})
