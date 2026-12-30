import { h } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { RouterProvider, RouterView } from '../components'
import { createRouter, onBeforeRouteLeave, onBeforeRouteUpdate } from '../router'
import type { NavigationGuard, RouteMiddleware, RouteRecord } from '../types'

// What a guard or route middleware returns, on a navigation: `true` and
// nothing continue, a string redirects, everything else cancels. A check that
// answers `null` or an object must not open the route. A leave guard decides
// nothing about access: there an unknown value continues.
const Page = () => null

const routes = (admin: Partial<RouteRecord>): RouteRecord[] => [
  { path: '/', component: Page },
  { path: '/login', component: Page },
  { path: '/admin', component: Page, ...admin } as RouteRecord,
]

/** The first navigation settled, so what follows is a plain `push`. */
async function ready(options: Parameters<typeof createRouter>[0]) {
  const router = createRouter(options)
  await router.push('/login')

  return router
}

// The types refuse these values; plain JavaScript and `any` do not.
const answer = (value: unknown) => (() => value) as unknown as NavigationGuard & RouteMiddleware

const unknownAnswers: Array<[string, unknown, string]> = [
  ['null', null, 'null'],
  ['a promise of null', Promise.resolve(null), 'null'],
  ['zero', 0, 'a number'],
  ['a number', 48213, 'a number'],
  ['a session object', { user: 'ada', token: 'SECRET-TOKEN' }, 'an object'],
  ['a { redirect } object', { redirect: '/login' }, 'an object with redirect'],
  ['an empty object', {}, 'an object'],
  ['a function', () => true, 'a function'],
]

let warn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  warn.mockRestore()
})

const printed = (part = '[Pyreon Router]') => warn.mock.calls.map((c: unknown[]) => c.join(' ')).filter((line: string) => line.includes(part))

describe('a value the router does not know cancels the navigation', () => {
  it.each(unknownAnswers)('beforeEnter returning %s', async (_name, value, shown) => {
    const router = await ready({ routes: routes({ beforeEnter: answer(value) }) })
    expect(await router.push('/admin')).toBe('cancelled')
    expect(router.currentRoute().path).toBe('/login')
    const hits = printed('so the navigation was cancelled')
    expect(hits).toHaveLength(1)
    expect(hits[0]).toContain(`[Pyreon Router] guard (/admin) returned ${shown}, so`)
    expect(hits[0]).not.toMatch(/SECRET-TOKEN|token|48213/)
    router.destroy()
  })

  it.each(unknownAnswers)('beforeEach returning %s', async (_name, value) => {
    const router = await ready({ routes: routes({}), beforeEach: [(to, from) => (to.path === '/admin' ? answer(value)(to, from) : true)] })
    expect(await router.push('/admin')).toBe('cancelled')
    router.destroy()
  })

  it.each(unknownAnswers)('route middleware returning %s', async (_name, value, shown) => {
    const router = await ready({ routes: routes({ middleware: answer(value) }) })
    expect(await router.push('/admin')).toBe('cancelled')
    expect(printed(`middleware (/admin) returned ${shown}, so`)).toHaveLength(1)
    router.destroy()
  })

  it('the first unknown answer stops the chain', async () => {
    const later = vi.fn(() => true)
    const router = await ready({ routes: routes({ beforeEnter: [answer(null), later] }) })
    await router.push('/admin')
    expect(later).not.toHaveBeenCalled()
    router.destroy()
  })

  it('the warning names the guard and the route pattern, never the path', async () => {
    const requireUser = answer(null)
    Object.defineProperty(requireUser, 'name', { value: 'requireUser' })
    const team = { path: '/team/:team', component: Page, children: [{ path: 'member/:id', component: Page, beforeEnter: requireUser }] }
    const router = await ready({ routes: [...routes({}), team] })
    await router.push('/team/blue/member/ada-lovelace?token=T1')
    expect(printed('so the navigation was cancelled')).toEqual([expect.stringContaining('requireUser (/team/:team/member/:id) returned null, so')])
    expect(printed().join()).not.toMatch(/ada-lovelace|blue|T1/)
    router.destroy()
  })

  it('warns once per guard and route, whatever the path', async () => {
    const guard = answer(null)
    const table = [...routes({}), { path: '/a/:id', component: Page }, { path: '/b', component: Page }]
    // A guard created anew, as a server does for every request, is the same guard.
    for (let i = 0; i < 3; i++) {
      const router = await ready({ routes: table, beforeEach: [(to, from) => (to.path === '/login' ? true : guard(to, from))] })
      await router.push(`/a/${i}`)
      await router.push('/b')
      router.destroy()
    }
    expect(printed('so the navigation was cancelled').map((line: string) => /\((.*?)\) returned/.exec(line)?.[1])).toEqual(['/a/:id', '/b'])
  })

  it('a path no route matches', async () => {
    const router = await ready({ routes: routes({}), beforeEach: [(to, from) => (to.path === '/nowhere' ? answer(null)(to, from) : true)] })
    await router.push('/nowhere')
    expect(printed('(no route) returned null')).toHaveLength(1)
    router.destroy()
  })

  it('a navigation that was superseded reports nothing', async () => {
    const onError = vi.fn()
    let release = (_: unknown) => {}
    const slow = (() => new Promise((resolve) => (release = resolve))) as unknown as RouteMiddleware
    const router = await ready({ routes: routes({ middleware: slow }), onError: onError as () => undefined })
    const first = router.push('/admin')
    const second = router.push('/')
    release(null)
    expect(await first).toBe('superseded')
    expect(await second).toBe('committed')
    expect(onError).not.toHaveBeenCalled()
    expect(printed('returned null')).toHaveLength(0)
    router.destroy()
  })
})

describe('an unknown answer is reported', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it.each(['development', 'production'])('through onError, every time, in %s', async (env) => {
    vi.stubEnv('NODE_ENV', env)
    const onError = vi.fn(() => undefined)
    const router = await ready({ routes: routes({ beforeEnter: answer(48213) }), onError })
    expect(await router.push('/admin')).toBe('cancelled')
    expect(await router.push('/admin')).toBe('cancelled')
    expect(onError).toHaveBeenCalledTimes(2)
    const [error, route] = onError.mock.calls[0] as unknown as [Error, { path: string }]
    expect(error.message).toContain('https://pyreon.dev/docs/router#what-a-guard-returns')
    expect(error.message).not.toContain('48213')
    expect(route.path).toBe('/admin')
    router.destroy()
  })

  it('on the first navigation, which shows nothing', async () => {
    const onError = vi.fn(() => undefined)
    const router = createRouter({ routes: routes({}), url: '/admin', beforeEach: [answer(1)], onError })
    await router.isReady()
    expect(onError).toHaveBeenCalledTimes(1)
    router.destroy()
  })

  it('to the console in production without an onError', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const router = await ready({ routes: routes({ middleware: answer({ token: 'SECRET-TOKEN' }) }) })
    await router.push('/admin')
    expect(error.mock.calls.map(String)).toEqual(['[Pyreon Router] a guard or middleware returned an unknown value: https://pyreon.dev/docs/router#what-a-guard-returns'])
    expect(warn).not.toHaveBeenCalled()
    error.mockRestore()
    router.destroy()
  })
})

describe('leaving a page is no access decision', () => {
  const form = (record: Partial<RouteRecord>): RouteRecord[] => [
    { path: '/', component: Page },
    { path: '/form', component: Page, ...record },
    { path: '/form/:id', component: Page, ...record },
  ]

  /** A page that calls `setup` in its component, at `url`. */
  async function page(url: string, setup: () => void) {
    const onError = vi.fn(() => undefined)
    const router = createRouter({ routes: form({}), url, onError })
    const App = () => {
      setup()

      return h(RouterView, { router })
    }
    const el = document.createElement('div')
    const unmount = mount(h(RouterProvider, { router }, h(App, {})), el)
    await router.isReady()

    return { router, onError, done: () => (unmount(), router.destroy()) }
  }

  it.each(unknownAnswers)('beforeLeave returning %s continues, with a warning', async (_name, value, shown) => {
    const onError = vi.fn(() => undefined)
    const router = createRouter({ routes: form({ beforeLeave: answer(value) }), onError })
    await router.push('/form')
    expect(await router.push('/')).toBe('committed')
    expect(printed()).toEqual([expect.stringContaining(`beforeLeave (/form) returned ${shown}, which is not an answer, so the navigation continued.`)])
    expect(onError).not.toHaveBeenCalled()
    router.destroy()
  })

  it('beforeLeave: false stays, a string redirects, and the guards after an unknown answer still run', async () => {
    const router = createRouter({ routes: [...form({ beforeLeave: [answer(1), (to) => (to.path === '/' ? false : to.path === '/login' ? '/form/7' : true)] }), { path: '/login', component: Page }] })
    await router.push('/form')
    expect(await router.push('/')).toBe('cancelled')
    await router.push('/login')
    expect(router.currentRoute().path).toBe('/form/7')
    router.destroy()
  })

  it.each([['a number', 1], ['a promise of null', Promise.resolve(null)]])('onBeforeRouteLeave returning %s continues, with a warning', async (_name, value) => {
    const t = await page('/form', () => onBeforeRouteLeave(answer(value)))
    expect(await t.router.push('/')).toBe('committed')
    expect(printed('which is not an answer, so the navigation continued')).toEqual([expect.stringContaining('[Pyreon Router] onBeforeRouteLeave (/form) returned')])
    expect(t.onError).not.toHaveBeenCalled()
    t.done()
  })

  it('onBeforeRouteLeave: false stays, and a throw is reported', async () => {
    let answers: () => boolean = () => false
    const t = await page('/form', () => onBeforeRouteLeave(() => answers()))
    expect(await t.router.push('/')).toBe('cancelled')
    expect(t.onError).not.toHaveBeenCalled()
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    answers = () => {
      throw new Error('boom')
    }
    expect(await t.router.push('/')).toBe('cancelled')
    expect(t.onError).toHaveBeenCalledTimes(1)
    error.mockRestore()
    t.done()
  })

  it('onBeforeRouteUpdate is no leave guard: an unknown answer cancels, under the name of the guard', async () => {
    // Registered before the first navigation, so it is asked about `/form/1` too.
    const keepDraft: NavigationGuard = (to, from) => (to.path === '/form/2' ? answer(null)(to, from) : true)
    const t = await page('/form/1', () => onBeforeRouteUpdate(keepDraft))
    expect(await t.router.push('/form/2')).toBe('cancelled')
    expect(printed()).toEqual([expect.stringContaining('[Pyreon Router] keepDraft (/form/:id) returned null, so the navigation was cancelled')])
    expect(t.onError).toHaveBeenCalledTimes(1)
    t.done()
  })
})

describe('the known answers', () => {
  it.each([['true', true], ['nothing', undefined], ['a promise of true', Promise.resolve(true)]])('%s continues, without a warning', async (_name, value) => {
    const router = await ready({ routes: routes({ beforeEnter: answer(value), middleware: answer(value) }) })
    expect(await router.push('/admin')).toBe('committed')
    expect(warn).not.toHaveBeenCalled()
    router.destroy()
  })

  it('one declared function that returns nothing is a global guard, a `beforeEnter` and a middleware', async () => {
    const load = vi.fn<() => Promise<void>>(async () => {})
    const router = await ready({ routes: routes({ beforeEnter: load, middleware: load }), beforeEach: [load] })
    load.mockClear()
    expect(await router.push('/admin')).toBe('committed')
    expect(load).toHaveBeenCalledTimes(3)
    expect(warn).not.toHaveBeenCalled()
    router.destroy()
    // @ts-expect-error `null` is no answer: a check that finds nobody must say `false`
    const refused: NavigationGuard = () => null
    expect(refused).toBeTypeOf('function')
  })

  it('false cancels, without a warning', async () => {
    const router = await ready({ routes: routes({ beforeEnter: () => false }) })
    expect(await router.push('/admin')).toBe('cancelled')
    expect(warn).not.toHaveBeenCalled()
    router.destroy()
  })

  it('a string redirects, from a guard and from middleware', async () => {
    for (const step of [{ beforeEnter: () => '/login' }, { middleware: () => '/login' }]) {
      const router = createRouter({ routes: routes(step) })
      await router.push('/admin')
      expect(router.currentRoute().path).toBe('/login')
      router.destroy()
    }
  })
})
