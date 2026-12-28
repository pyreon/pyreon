// @vitest-environment happy-dom
/**
 * A `redirect()` that runs on the server reaches the browser in three ways: as a `Location` header, as the result of an
 * action, and as the data of a page. Under a base all three lead to the same page, and none leaves the host. The server and
 * the router are real; `fetch` goes to the server, with a cookie jar.
 */
import { h } from '@pyreon/core'
import type { RouteRecord, Router } from '@pyreon/router'
import { createRouter, redirect, RouterView, serverData, setActiveRouter } from '@pyreon/router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ActionContext } from '../actions'
import { createServer } from '../entry-server'
import { _actionStub, _defineActionWithId, _registerActionRoutes, _resetActions } from '../internal'
import { getSession, requireUser, sessionMiddleware } from '../session'

const ORIGIN = 'http://localhost'

let target = '/'
let jar: Map<string, string>
let router: Router
let assign: ReturnType<typeof vi.spyOn>

function routes(on: 'server' | 'browser'): RouteRecord[] {
  const Page = () => h(RouterView, null)
  const loader = (run: () => unknown) => (on === 'server' ? { serverLoader: async () => run() } : { hasServerLoader: true, serverData: serverData() })

  return [
    { path: '/', component: Page },
    { path: '/login', component: Page },
    { path: '/dash', component: Page, ...loader(() => ({ secret: 'the dashboard' })) },
    { path: '/moved', component: Page, ...loader(() => redirect(target)) },
    { path: '*', component: Page },
  ] as RouteRecord[]
}

const server = createServer({
  routes: routes('server'),
  routeMiddleware: [{ pattern: '/dash', patterns: ['/dash'], middleware: requireUser({ redirectTo: '/login' }) }],
  config: { mode: 'ssr', ssr: { mode: 'string' }, base: '/app/' },
  middleware: [sessionMiddleware({ secret: 's'.repeat(32) })],
})

/** One request with the cookies of the jar. A browser's `fetch` follows a redirect; a caller that wants to see it does not. */
async function send(url: string, init: RequestInit = {}): Promise<Response> {
  const request = new Request(new URL(url, ORIGIN), init)
  request.headers.set('cookie', [...jar].map(([name, value]) => `${name}=${value}`).join('; '))
  request.headers.set('origin', ORIGIN)
  const answer = await server(request)
  for (const cookie of answer.headers.getSetCookie()) {
    const [, name, value] = /^([^=]+)=([^;]*)/.exec(cookie)!
    jar.set(name!, value!)
  }

  return answer
}

const DomResponse = Response

/** happy-dom's `Response` drops `Set-Cookie`. A server's keeps it. */
class ServerResponse extends DomResponse {
  // A copy that happy-dom makes itself is one of its own class.
  static override [Symbol.hasInstance](value: unknown): boolean {
    return DomResponse.prototype.isPrototypeOf(value as object)
  }

  constructor(body?: BodyInit | null, init?: ResponseInit) {
    super(body, init)
    for (const cookie of new Headers(init?.headers).getSetCookie()) this.headers.append('set-cookie', cookie)
  }
}

const address = (): string => window.location.pathname + window.location.search + window.location.hash

beforeEach(() => {
  jar = new Map()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {})
  vi.stubGlobal('Response', ServerResponse)
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => send(url, init))
  window.history.replaceState(null, '', '/app/')
  router = createRouter({ routes: routes('browser'), mode: 'history', base: '/app' })
  setActiveRouter(router as never)
  _registerActionRoutes({ go: '/login', sign_in: '/login' })
  _defineActionWithId('go', () => redirect(target))
  _defineActionWithId('sign_in', async ({ request, formData, json }: ActionContext) => {
    await getSession(request).set('userId', 'u1')
    redirect(String(formData?.get('next') ?? (json as { next: string }).next))
  })
})

afterEach(() => {
  router.destroy()
  setActiveRouter(null)
  _resetActions()
  _registerActionRoutes({})
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  sessionStorage.clear()
  window.history.replaceState(null, '', '/')
})

describe('redirect() under /app, on the server', () => {
  it.each([
    // [written, Location header, address after an action or a client navigation]
    ['/dash?a=1', '/app/dash?a=1', '/app/dash?a=1'],
    ['/app/other?a=1', '/app/other?a=1', '/app/other?a=1'],
    ['/application', '/app/application', '/app/application'],
    ['/app', '/app', '/app/'],
    ['/app?x=1', '/app?x=1', '/app/?x=1'],
    ['/app#x', '/app#x', '/app/#x'],
    // A path in the header. Without the base it would name a host: refused.
    ['/app//other.example/x', '/app//other.example/x', '/app/'],
    ['/app/\\other.example/x', '/app/\\other.example/x', '/app/'],
    ['/app/%2F/other.example/x', '/app/%2F/other.example/x', '/app/%2F/other.example/x'],
    ['//other.example/x', '/app/', '/app/'],
  ])('%s: Location %s, and the browser shows %s', async (written, location, shown) => {
    target = written
    jar.set('no', 'session')

    const posted = await send('/app/login?_action=go', { method: 'POST', body: new URLSearchParams({ a: '1' }) })
    expect([posted.status, posted.headers.get('location')]).toEqual([303, location])
    expect(new URL(location, ORIGIN).origin).toBe(ORIGIN)

    // `/dash` asks for a session: sign in, so that both ways end where they are sent.
    await send('/app/login?_action=sign_in', { method: 'POST', body: new URLSearchParams({ next: '/' }) })
    void _actionStub('go')({})
    await vi.waitFor(() => expect(address()).toBe(shown))

    await router.push('/login')
    await router.push('/moved')
    expect(address()).toBe(shown)
    expect(assign).not.toHaveBeenCalled()
  })
})

describe('signing in under /app', () => {
  it('without JavaScript: the page, the sign-in page, the form, the page', async () => {
    const refused = await send('/app/dash')
    expect([refused.status, refused.headers.get('location')]).toEqual([302, '/app/login?next=%2Fapp%2Fdash'])

    const next = new URL(refused.headers.get('location')!, ORIGIN).searchParams.get('next')!
    expect((await send(refused.headers.get('location')!)).status).toBe(200)
    const signedIn = await send('/app/login?_action=sign_in', { method: 'POST', body: new URLSearchParams({ next }) })
    expect([signedIn.status, signedIn.headers.get('location')]).toEqual([303, '/app/dash'])

    expect((await send(signedIn.headers.get('location')!)).status).toBe(200)
  })

  it('through the action call: the same pages, without a document load', async () => {
    await router.push('/dash')
    expect(address()).toBe('/app/login?next=%2Fapp%2Fdash')

    void _actionStub('sign_in')({ next: router.currentRoute().query.next })
    await vi.waitFor(() => expect(address()).toBe('/app/dash'))
    expect(router.currentRoute().path).toBe('/dash')
    expect(assign).not.toHaveBeenCalled()
  })
})
