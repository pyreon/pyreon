/** Every way a page can answer with `redirect()`, for an app under a base, and for one without. */
import type { ComponentFn } from '@pyreon/core'
import { h, lazy } from '@pyreon/core'
import { redirect, RouterView } from '@pyreon/router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHandler } from '../handler'

const Page: ComponentFn = () => h('p', null, 'page')
const App: ComponentFn = () => h(RouterView, null)

const WAYS = {
  loader: (to: string) => ({ component: Page, loader: () => redirect(to, 303) }),
  guard: (to: string) => ({ component: Page, beforeEnter: () => to }),
  component: (to: string) => ({ component: () => redirect(to, 303) }),
  'route redirect': (to: string) => ({ component: Page, redirect: to }),
}

const get = (mode: 'string' | 'stream', base: string | undefined, route: object): Promise<Response> =>
  createHandler({ App, routes: [{ path: '/from', ...route }, { path: '/login', component: Page }] as never, mode, ...(base === undefined ? {} : { base }) })(
    new Request(`http://localhost${base?.replace(/\/$/, '') ?? ''}/from`),
  )

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => vi.restoreAllMocks())

describe.each(['string', 'stream'] as const)('a redirect in %s mode', (mode) => {
  describe.each(Object.entries(WAYS))('by a %s', (way, route) => {
    it.each([
      ['/login', '/app/login', '/login'],
      ['/login?next=/app/x#top', '/app/login?next=/app/x#top', '/login?next=/app/x#top'],
      ['/', '/app/', '/'],
      ['/application', '/app/application', '/application'],
      ['/app/login', '/app/login', '/app/login'],
      // The `redirect` of a route leads to a path of the app only.
      ['https://other.test/x', ...(way === 'route redirect' ? ['/app/', '/'] : ['https://other.test/x', 'https://other.test/x'])],
      ['//other.test/x', '/app/', '/'],
    ])('to %s: %s under /app, %s without a base', async (to, underBase, withoutBase) => {
      for (const [base, location] of [['/app', underBase], ['/app/', underBase], [undefined, withoutBase]] as const) {
        const answer = await get(mode, base, route(to))

        expect(answer.status).toBeGreaterThanOrEqual(300)
        expect(answer.status).toBeLessThan(400)
        expect(answer.headers.get('location')).toBe(location)
      }
    })
  })
})

describe('a component that redirects after the stream has started', () => {
  const late = (to: string) => ({
    component: () =>
      h('main', null, h('h1', null, 'before'), h(lazy(() => new Promise<{ default: ComponentFn }>((done) => setTimeout(() => done({ default: () => redirect(to) }), 5))), null)),
  })

  it.each([
    ['/login', '/app/login', '/login'],
    ['//other.test/x', '/app/', '/'],
    ['https://other.test/x', 'https://other.test/x', 'https://other.test/x'],
  ])('to %s: the page leaves for %s under /app, for %s without a base', async (to, underBase, withoutBase) => {
    for (const [base, address] of [['/app/', underBase], [undefined, withoutBase]] as const) {
      const html = await (await get('stream', base, late(to))).text()

      expect(html).toContain('<h1>before</h1>')
      expect(html).toContain(`<meta http-equiv="refresh" content="0;url=${address}"><script>location.replace("${address}")</script>`)
    }
  })
})
