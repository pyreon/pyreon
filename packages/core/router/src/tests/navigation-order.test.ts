/** The order of a navigation's steps in the browser: a `push`, and the first page (`navigation-order.cases.ts`). */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
// Registers the default chrome a layout-less not-found page renders in.
import '../components'
import { guardNotFoundPages } from '../guard-not-found'
import { notFound } from '../not-found'
import { createRouter } from '../router'
import type { NavigationGuard, RouterInstance } from '../types'
import { eachStepRefuses, ENTER, LEAVE, orderApp, type Refusal } from './navigation-order.cases'

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => vi.restoreAllMocks())

/** A router for the app at `url`, and how it stands once its first page is there. */
async function open(url: string, step?: string, how?: Refusal, options = {}) {
  const { log, options: app, added } = orderApp('loader', step, how)
  const errors: string[] = []
  const router = createRouter({ ...app, url, onError: (error) => void errors.push((error as Error).message), ...options }) as unknown as RouterInstance
  router.beforeEach(added)
  await router.isReady()

  return { log, router, at: () => [router.currentRoute().path, router.currentRoute().matched.length], errors }
}

describe('push', () => {
  const steps = [...LEAVE, ...ENTER]

  test('the order', async () => {
    const { log, router } = await open('/')
    expect(await router.push('/admin/users')).toBe('committed')
    expect(log).toEqual([...steps, 'loader'])
  })

  test('Back runs the same steps', async () => {
    const { log, router } = await open('/admin/users')
    await router.push('/login')
    log.length = 0
    router.back()
    await vi.waitFor(() => expect(router.currentRoute().path).toBe('/admin/users'))
    // The data of the page is still in the cache.
    expect(log).toEqual(ENTER)
  })

  test.each<[Refusal, string, string, string[]]>([
    ['false', 'cancelled', '/', []],
    ['path', 'committed', '/login', []],
    ['redirect', 'cancelled', '/', []],
    ['error', 'cancelled', '/', ['refused']],
    ['notFound', 'cancelled', '/', []],
  ])('a step that refuses (%s): nothing after it runs', async (how, result, path, errors) => {
    await eachStepRefuses(
      steps,
      how,
      async (step) => {
        const page = await open('/', step, how)

        return { log: page.log, end: [await page.router.push('/admin/users'), ...page.at(), page.errors] }
      },
      [result, path, 1, errors],
    )
  })
})

describe('the first page', () => {
  test('the order', async () => {
    const { log, router } = await open('/admin/users')
    expect(router.currentRoute().matched).toHaveLength(2)
    expect(log).toEqual([...ENTER, 'loader'])
  })

  test.each<[Refusal, string, number, string[]]>([
    ['false', '/admin/users', 0, []],
    ['path', '/login', 1, []],
    ['redirect', '/admin/users', 0, []],
    ['error', '/admin/users', 0, ['refused']],
    ['notFound', '/admin/users', 0, []],
  ])('a step that refuses (%s): nothing after it runs, and nothing of the route shows', async (how, path, matched, errors) => {
    await eachStepRefuses(
      ENTER,
      how,
      async (step) => {
        const page = await open('/admin/users', step, how)

        return { log: page.log, end: [...page.at(), page.errors] }
      },
      [path, matched, errors],
    )
  })
})

describe('a global guard that is registered while the steps of the routes run', () => {
  test.each([
    ['push', '/'],
    ['the first page', '/admin/users'],
  ])('%s: it is asked before anything shows, once', async (_path, url) => {
    const seen: string[] = []
    const late: NavigationGuard = (to) => {
      if (to.path !== '/admin/users') return true
      seen.push(to.path)

      return false
    }
    const { options, log } = orderApp('loader')
    const admin = options.routes[2]!
    const router = createRouter({ ...options, url, routes: [...options.routes.slice(0, 2), { ...admin, middleware: () => void router.beforeEach(late) }] })
    await router.isReady()
    if (url === '/') expect(await router.push('/admin/users')).toBe('cancelled')
    expect(seen).toEqual(['/admin/users'])
    expect(log).not.toContain('loader')
    expect(router.currentRoute().matched).toHaveLength(url === '/' ? 1 : 0)
  })

  test('one that replaces itself on every run is not asked again after the routes', async () => {
    let runs = 0
    const { options } = orderApp('loader')
    const router = createRouter({ ...options, url: '/' })
    await router.isReady()
    const arm = (): void => {
      const off = router.beforeEach(() => {
        off()
        arm()
        runs++
      })
    }
    arm()
    expect(await router.push('/admin/users')).toBe('committed')
    // Itself, and the one it registered.
    expect(runs).toBe(2)
  })

  test('its `notFound()` is bare when a step of a route that is not on the page ran', async () => {
    const { options } = orderApp('loader')
    const middleware = () => void router.beforeEach((to) => (to.path === '/admin/users' ? notFound() : true))
    const router = createRouter({
      ...options,
      url: '/',
      guardNotFound: guardNotFoundPages(),
      routes: [{ ...options.routes[0]!, notFoundComponent: () => null }, { ...options.routes[2]!, middleware }],
    })
    await router.isReady()
    expect(await router.push('/admin/users')).toBe('cancelled')
    expect(router.currentRoute().path).toBe('/')
  })
})
