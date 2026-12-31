/**
 * `safeRedirectLocation(target, base)` is what a server or a static build sends for `redirect(target)`. In the browser the
 * router follows the same call, so both have to end at the same address.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRouter, redirect, safeRedirectLocation } from '../index'
import { _asDocument, _redirectForRouter } from '../redirect'
import { setActiveRouter } from '../router'

const Page = (): null => null

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
  setActiveRouter(null)
  window.history.replaceState(null, '', '/')
})

/** Where the browser is after a page whose loader or guard redirects to `target`. */
async function browserGoesTo(target: string, base: string, by: 'loader' | 'guard'): Promise<string> {
  window.history.replaceState(null, '', `${base}/`)
  const router = createRouter({
    mode: 'history',
    base,
    routes: [
      { path: '/from', component: Page, ...(by === 'loader' ? { loader: () => redirect(target) } : { beforeEnter: () => target }) },
      { path: '*', component: Page },
    ],
  })
  await router.push('/from')
  const { pathname, search } = window.location
  router.destroy()

  return pathname + search
}

describe('safeRedirectLocation with a base', () => {
  describe.each(['', '/app'])('base %j: the server sends what the browser shows', (base) => {
    it.each(['/login', '/', '/application', '/login?next=/app/members', '//other.test/x', '/\\other.test/x', 'javascript:alert(1)'])('%s', async (target) => {
      const sent = safeRedirectLocation(target, base)

      expect(await browserGoesTo(target, base, 'loader')).toBe(sent)
      expect(await browserGoesTo(target, base, 'guard')).toBe(sent)
      expect(sent.startsWith(`${base}/`)).toBe(true)
    })
  })

  it.each([
    ['/login', '/app/login'],
    ['/', '/app/'],
    ['/application', '/app/application'],
    ['/caf\u00e9#top', '/app/caf%C3%A9#top'],
    ['\\login', '/app\\login'],
    // The base is there already.
    ['/app', '/app'],
    ['/app/login', '/app/login'],
    ['/app?a=1', '/app?a=1'],
    ['/app#top', '/app#top'],
    // Not a path of the app.
    ['https://other.test/x', 'https://other.test/x'],
    ['login', 'login'],
    // Refused: the home page of the app, not of the origin.
    ['//other.test/x', '/app/'],
    ['javascript:alert(1)', '/app/'],
  ])('%s under /app: %s', (target, location) => {
    expect(safeRedirectLocation(target, '/app')).toBe(location)
    expect(safeRedirectLocation(target, '/app/')).toBe(location)
  })

  it('compares a base outside ASCII in the form it is sent in', () => {
    expect(safeRedirectLocation('/caf\u00e9/login', '/caf%C3%A9')).toBe('/caf%C3%A9/login')
  })

  it.each([undefined, '', '/'])('base %j changes nothing', (base) => {
    for (const target of ['/login', '/', '/app/login', '\\login', 'login', '//other.test/x', 'https://other.test/x', '/a b']) {
      expect(safeRedirectLocation(target, base)).toBe(safeRedirectLocation(target))
    }
  })
})

describe('_redirectForRouter', () => {
  it.each([
    ['/login', '/login'],
    ['/app/login?a=1#top', '/login?a=1#top'],
    ['/application', '/application'],
    ['/app/app/login', '/app/login'],
    ['/app', '/'],
    ['/app/', '/'],
    ['/app?x=1', '/?x=1'],
    ['/app#x', '/#x'],
    ['https://other.test/app/x', 'https://other.test/app/x'],
    ['login', 'login'],
    // What is left without the base names a host: refused.
    ['/app//other.test/x', '/'],
    ['/app/\\other.test/x', '/'],
    ['/app\\/other.test/x', '/'],
    ['/app/\t/other.test/x', '/'],
    ['/ap\np//other.test/x', '/'],
    ['/app///other.test/x', '/'],
    // An escaped slash is a letter of the path.
    ['/app/%2F/other.test/x', '/%2F/other.test/x'],
    ['/app%2F/other.test/x', '/app%2F/other.test/x'],
    ['//other.test/x', '/'],
    ['javascript:alert(1)', '/'],
  ])('%j under /app is %s', (target, sent) => {
    expect(_redirectForRouter(target, '/app')).toBe(sent)
    expect(_redirectForRouter(target, '/app/')).toBe(sent)
  })

  it.each(['', '/'])('base %j takes nothing away', (base) => {
    for (const target of ['/login', '/app/login', '/app', '//other.test/x', 'https://other.test/x', '/a b']) {
      expect(_redirectForRouter(target, base)).toBe(safeRedirectLocation(target))
    }
  })

  it.each(['/login', '/app/login', '/application', '/', '/app/caf\u00e9?a=1'])('%s ends where the `Location` header leads', async (target) => {
    expect(await browserGoesTo(_redirectForRouter(target, '/app'), '/app', 'loader')).toBe(safeRedirectLocation(target, '/app'))
  })
})

describe('_asDocument', () => {
  it('is the whole address on the web', () => {
    expect(_asDocument('/app/login?a=1#top')).toBe(`${window.location.origin}/app/login?a=1#top`)
    // Never another host, whatever the path starts with.
    expect(new URL(_asDocument('//other.test/x') as string).origin).toBe(window.location.origin)
  })

  it('goes there itself in an app shell, where a redirect does not lead', () => {
    const assign = vi.fn()
    vi.stubGlobal('location', { origin: 'tauri://localhost', assign })
    try {
      expect(_asDocument('/static')).toBe(false)
      expect(assign.mock.calls).toEqual([['/static']])
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
