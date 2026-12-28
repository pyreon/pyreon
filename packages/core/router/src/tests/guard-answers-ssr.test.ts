// @vitest-environment node
import { isServer } from '@pyreon/reactivity'
import { isNotFoundError, notFound } from '../not-found'
import { createRouter } from '../router'
import { preloadRoute, runServerLoaders } from '../server-loaders'
import type { RouteRecord, RouterInstance } from '../types'

// The server half of guard-answers.test.ts: a value the router does not know
// refuses the page and its data, and no loader runs.
const Page = () => null

const make = (step: 'beforeEnter' | 'beforeEach' | 'middleware', value: unknown) => {
  const ran = { n: 0 }
  const load = async () => {
    ran.n++
    return { secret: 'S' }
  }
  const admin = { path: '/admin', component: Page, loader: load, serverLoader: load, ...(step === 'beforeEach' ? {} : { [step]: () => value }) }
  const routes = [{ path: '/', component: Page }, admin] as RouteRecord[]
  const global = step === 'beforeEach' ? { beforeEach: [(() => value) as () => boolean] } : {}

  return { ran, router: () => createRouter({ routes, url: '/admin', mode: 'history', ...global }) }
}

const steps = ['beforeEnter', 'beforeEach', 'middleware'] as const
const unknownAnswers: Array<[string, unknown]> = [['null', null], ['a promise of null', Promise.resolve(null)], ['0', 0], ['a { redirect } object', { redirect: '/login' }]]

describe.each(steps)('%s on the server', (step) => {
  let warn: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => {
    warn.mockRestore()
  })

  it.each(unknownAnswers)('returning %s hides the page and runs no loader', async (_name, value) => {
    expect(isServer).toBe(true)
    const { ran, router } = make(step, value)
    const r = router()
    await preloadRoute(r, '/admin')
    expect((r as unknown as RouterInstance)._initialGate()).toBe(true)
    expect(ran.n).toBe(0)
    expect(warn.mock.calls.some((c: unknown[]) => String(c[0]).includes('so the navigation was cancelled'))).toBe(true)
  })

  it.each(unknownAnswers)('returning %s denies the data request with 403', async (_name, value) => {
    const { ran, router } = make(step, value)
    expect(await runServerLoaders(router(), '/admin')).toEqual({ kind: 'denied', status: 403 })
    expect(ran.n).toBe(0)
  })

  it.each([['true', true], ['nothing', undefined]])('returning %s renders the page and runs the loader', async (_name, value) => {
    const { ran, router } = make(step, value)
    const r = router()
    await preloadRoute(r, '/admin')
    expect((r as unknown as RouterInstance)._initialGate()).toBe(false)
    expect(ran.n).toBe(1)
  })
})

it('a guard written as `() => notFound()` still answers not found: notFound() throws', async () => {
  const routes: RouteRecord[] = [{ path: '/', component: Page }, { path: '/gone', component: Page, beforeEnter: () => notFound() }]
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const err = await preloadRoute(createRouter({ routes, url: '/gone', mode: 'history' }), '/gone').then(() => null, (e: unknown) => e)
  expect(isNotFoundError(err)).toBe(true)
  expect(warn.mock.calls.some((c) => String(c[0]).includes('so the navigation was cancelled'))).toBe(false)
  warn.mockRestore()
})
