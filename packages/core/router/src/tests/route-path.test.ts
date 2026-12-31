/**
 * The `path` of a route is the address as you read it, in one form for every way to write it. So a guard, a loader or a
 * hook that compares it reads the names that decide which page is shown. It is still an address: a space and signs
 * such as `/`, `?`, `%` and `<` in a name stay escapes.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { resolveRoute } from '../match'
import { createRouter, setActiveRouter } from '../router'
import { preloadRoute } from '../server-loaders'
import type { RouteRecord, RouterInstance, RouterOptions } from '../types'

const Page = () => null
const page = (path: string, more: Partial<RouteRecord> = {}): RouteRecord => ({ path, component: Page, ...more })
const pathOf = (address: string, routes: RouteRecord[]): string => resolveRoute(address, routes).path

let router: RouterInstance | undefined

function start(options: Partial<RouterOptions>): RouterInstance {
  router = createRouter({ mode: 'memory', routes: [], ...options }) as RouterInstance

  return router
}

afterEach(() => {
  router?.destroy()
  router = undefined
  setActiveRouter(null)
})

describe('the path of a route', () => {
  const routes = [page('/'), page('/about'), page('/café'), page('/@me/a b'), page('/users/:id'), page('/files/:rest*')]

  it.each([
    ['/about', '/about'],
    ['/%61bout?q=%61#%61', '/about'],
    ['//about', '/about'],
    ['/about/', '/about/'],
    ['/%61bout//', '/about/'],
    ['/caf%C3%A9', '/café'],
    ['/caf%c3%a9', '/café'],
    ['/%40me/a%20b', '/@me/a%20b'],
    ['/@me/a b', '/@me/a%20b'],
    ['/users/%C3%A9', '/users/é'],
    ['/users/a%2fb', '/users/a%2Fb'],
    ['/users/50%', '/users/50%25'],
    ['/files//a/%62/c', '/files/a/b/c'],
    ['/unknown/%C3%A9%3Cb%3E', '/unknown/é%3Cb%3E'],
    ['/', '/'],
    ['', ''],
  ])('%s is %s', (address, path) => {
    expect(pathOf(address, routes)).toBe(path)
    // Also where a route for every address takes it.
    expect(pathOf(address, [page('*')])).toBe(path)
    expect(pathOf(path, routes)).toBe(path)
  })

  it.each([
    ['//', '/'],
    ['/%61bout', '/about'],
    ['//about/', '/about'],
    ['/caf%C3%A9', '/café'],
    ['/%40me/a%20b/', '/@me/a b'],
    ['/users/%C3%A9', '/users/:id'],
  ])('%s is the page %s', (address, page) => {
    expect(resolveRoute(address, routes).matched.map((record) => record.path)).toEqual([page])
  })

  it('leaves what a param is as it was sent', () => {
    expect(resolveRoute('/users/a%2Fb', routes).params).toEqual({ id: 'a/b' })
    expect(resolveRoute('/users/50%', routes).params).toEqual({ id: '50%' })
    expect(resolveRoute('/users/50%25', routes).params).toEqual({ id: '50%' })
    expect(resolveRoute('/users/%3Cb%3E%3F', routes).params).toEqual({ id: '<b>?' })
    expect(resolveRoute('/users/cafe%CC%81', routes).params).toEqual({ id: 'café'.normalize('NFD') })
    expect(resolveRoute('/files//a%20b/c%2Fd', routes).params).toEqual({ rest: 'a b/c/d' })
  })
})

describe('who reads it', () => {
  const WAYS = ['/team/plan', '/%74eam/plan', '/team/%70lan', '/team//plan', '/team/pl%61n?tab=1#top']

  it('a guard of the router: every way to write the address is the same page to it', async () => {
    for (const address of WAYS) {
      const guarded = start({
        routes: [page('/'), page('/login'), page('/team', { children: [page('plan')] })],
        beforeEach: [(to) => to.path !== '/team/plan' || '/login'],
      })
      await guarded.push(address)
      expect([address, guarded.currentRoute().path]).toEqual([address, '/login'])
      guarded.destroy()
    }
  })

  it('the first page, in the browser and on a server', async () => {
    for (const url of WAYS) {
      const seen: string[] = []
      const first = start({
        url,
        mode: 'history',
        routes: [page('/team/plan', { loader: async ({ path }) => void seen.push(`loader ${path}`) })],
        beforeEach: [(to) => void seen.push(`guard ${to.path}`)],
      })
      await preloadRoute(first, url)
      expect([url, first.currentRoute().path, ...new Set(seen)]).toEqual([url, '/team/plan', 'guard /team/plan', 'loader /team/plan'])
      first.destroy()
    }
  })

  it.each([
    ['strip', '/about'],
    ['add', '/about/'],
  ] as const)('with `trailingSlash: %s`, any number of slashes at the end is one page', async (trailingSlash, path) => {
    const routes = [page('/'), page('/about')]
    for (const address of ['/about', '/about/', '/about//', '/about///?tab=1#top']) {
      const app = start({ routes, trailingSlash })
      await app.push(address)
      expect([address, app.currentRoute().path]).toEqual([address, path])
      app.destroy()
      const first = start({ routes, trailingSlash, mode: 'history', url: address })
      expect([address, first.currentRoute().path]).toEqual([address, path])
      first.destroy()
    }
    const root = start({ routes, trailingSlash, mode: 'history', url: '//' })
    expect(root.currentRoute().path).toBe('/')
  })

  it('`afterEach`, and a link to another way to write it stays on the page', async () => {
    const seen: string[] = []
    const app = start({ routes: [page('/'), page('/café')], afterEach: [(to, from) => void seen.push(`${from.path} ${to.path}`)] })
    await app.push('/café')
    await app.push('/caf%C3%A9')
    await app.push('/')
    expect(seen.at(-1)).toBe('/café /')
    expect(new Set(seen.join(' ').split(' '))).toEqual(new Set(['/', '/café']))
  })
})

it('random names: one path for every way to write them, and it is a plain address of the same page', () => {
  // mulberry32
  let state = 11
  const random = (n: number): number => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t

    return ((t ^ (t >>> 14)) >>> 0) % n
  }
  const LETTERS = ['a', 'B', '7', 'é', 'ž', '日', '😀', '@', ':', '*', '+', '~', '.', "'", '&', ' ', '%', '/', '?', '#', '\\', '<', '"', '\n', '\u00a0', '\u2028', '{', '|']
  const name = (): string => `${['n', 'é', '日', '@', '😀', '~'][random(6)]}${Array.from({ length: random(5) }, () => LETTERS[random(LETTERS.length)]).join('')}`
  /** One way to write a sign: as it is where that is possible, or as an escape with small or large digits. */
  const write = (sign: string): string => {
    const escape = [...new TextEncoder().encode(sign)].map((byte) => `%${byte.toString(16).padStart(2, '0')}`).join('')
    const ways = [escape, escape.toUpperCase(), ...('%/?#'.includes(sign) ? [] : [sign])]

    return ways[random(ways.length)]!
  }
  const seen = new Set<string>()
  for (let round = 0; round < 3000; round++) {
    const names = Array.from({ length: 1 + random(3) }, name)
    const address = (): string => names.map((text) => `${'/'.repeat(1 + random(2))}${[...text].map(write).join('')}`).join('')
    const routes = [page(`/${names.map((text) => encodeURIComponent(text)).join('/')}`), page('/:a/:b?/:c?')]
    const { path, matched } = resolveRoute(address(), routes)
    seen.add(path)

    expect(matched[0]).toBe(routes[0])
    for (let i = 0; i < 3; i++) expect(pathOf(address(), routes)).toBe(path)
    // As the browser and a server read it, and where only a param takes it.
    const { pathname, search, hash, host } = new URL(path, 'http://localhost')
    expect([pathOf(pathname, routes), search, hash, host]).toEqual([path, '', '', 'localhost'])
    expect(Object.values(resolveRoute(path, [routes[1]!]).params)).toEqual(names)
    expect(path).not.toMatch(/[\s\\<>"?#{|]|\/\//)
  }
  expect(seen.size).toBeGreaterThan(2000)
})
