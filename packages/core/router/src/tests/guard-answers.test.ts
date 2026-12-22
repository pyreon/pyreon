import { createRouter } from '../router'
import type { NavigationGuard, RouteMiddleware, RouteRecord } from '../types'

// What a guard or route middleware returns, on a navigation: `true` and
// nothing continue, a string redirects, everything else cancels. A check that
// answers `null` or an object must not open the route.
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
  ['zero', 0, '0'],
  ['a number', 3, '3'],
  ['a session object', { user: 'ada', token: 'SECRET-TOKEN' }, 'an object with user, token'],
  ['a { redirect } object', { redirect: '/login' }, 'an object with redirect'],
  ['an empty object', {}, 'an object'],
  ['a function', () => true, 'a function'],
]

describe('a value the router does not know cancels the navigation', () => {
  let warn: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => {
    warn.mockRestore()
  })

  const printed = () =>
    warn.mock.calls.map((c: unknown[]) => c.slice(1).reduce<string>((text, v) => text.replace('%s', String(v)), String(c[0])))

  it.each(unknownAnswers)('beforeEnter returning %s', async (_name, value, shown) => {
    const router = await ready({ routes: routes({ beforeEnter: answer(value) }) })
    expect(await router.push('/admin')).toBe('cancelled')
    expect(router.currentRoute().path).toBe('/login')
    const hits = printed().filter((line: string) => line.includes('so the navigation was cancelled'))
    expect(hits).toHaveLength(1)
    expect(hits[0]).toContain(`[Pyreon Router] guard (/admin) returned ${shown}, so`)
    expect(hits[0]).not.toContain('SECRET-TOKEN')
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
    expect(printed().some((line: string) => line.includes(`middleware (/admin) returned ${shown}, so`))).toBe(true)
    router.destroy()
  })

  it('beforeLeave returning null keeps the current route', async () => {
    const router = createRouter({ routes: [{ path: '/', component: Page }, { path: '/form', component: Page, beforeLeave: answer(null) }] })
    await router.push('/form')
    expect(await router.push('/')).toBe('cancelled')
    expect(router.currentRoute().path).toBe('/form')
    router.destroy()
  })

  it('the first unknown answer stops the chain', async () => {
    const later = vi.fn(() => true)
    const router = await ready({ routes: routes({ beforeEnter: [answer(null), later] }) })
    await router.push('/admin')
    expect(later).not.toHaveBeenCalled()
    router.destroy()
  })

  it('names a named guard, and a control character in the path does not reach the log', async () => {
    const requireUser = answer(null)
    Object.defineProperty(requireUser, 'name', { value: 'requireUser' })
    const router = await ready({ routes: [...routes({}), { path: '/u/:id', component: Page, beforeEnter: requireUser }] })
    await router.push('/u/a\u0085b')
    const line = printed().find((l: string) => l.includes('requireUser (/u/'))
    expect(line).toBeDefined()
    expect(line).not.toContain('\u0085')
    router.destroy()
  })
})

describe('the known answers', () => {
  it.each([['true', true], ['nothing', undefined], ['a promise of true', Promise.resolve(true)]])('%s continues, without a warning', async (_name, value) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const router = await ready({ routes: routes({ beforeEnter: answer(value), middleware: answer(value) }) })
    expect(await router.push('/admin')).toBe('committed')
    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
    router.destroy()
  })

  it('false cancels, without a warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const router = await ready({ routes: routes({ beforeEnter: () => false }) })
    expect(await router.push('/admin')).toBe('cancelled')
    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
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
