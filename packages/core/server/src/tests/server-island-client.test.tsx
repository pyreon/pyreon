// @vitest-environment happy-dom
/**
 * The CLIENT half of server islands — the marker's self-activation, the
 * fragment fetch, and every way that fetch can fail.
 *
 * `server-island.test.ts` runs under `node`, where `isClient` is false, so
 * the marker's `ref` branch never exists and `activateServerIslandElement`
 * is never called. That left the whole client mechanism unmeasured: the
 * ref, the idempotency stamp, the URL construction, the swap, and all
 * three failure paths.
 *
 * What makes these worth asserting rather than counting:
 *
 *   * **Two activation paths share one element.** A marker self-activates
 *     via its ref, and `activateServerIslands` also scans the document for
 *     markers. Both call the same function, so the `data-pyreon-si` stamp
 *     is the only thing standing between one fragment fetch and two — and
 *     a doubled fetch on a personalized endpoint is a doubled backend hit
 *     per island per page.
 *   * **The failure mode is the product.** A server island exists so the
 *     page around it stays cacheable; when the fragment fails, the page
 *     must keep the structural fallback rather than lose the region. A
 *     throw here would take down a route that is otherwise entirely fine.
 *   * **`el.isConnected` guards a swap into a torn-down tree.** Navigating
 *     away mid-fetch is ordinary, and the fetch is deliberately NOT
 *     aborted — the guard is the whole teardown story.
 */
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import { resetScope } from '@pyreon/reactivity'
import { createRouter, RouterProvider, setActiveRouter } from '@pyreon/router'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { activateServerIslands } from '../client'
import { isIslandName } from '../island-name'
import { _resetServerIslands, activateServerIslandElement, serverIsland, setServerIslandBase } from '../server-island'

const Badge: ComponentFn = () => h('span', null, 'live')

/** A fetch stub that records its calls and resolves on demand. */
function stubFetch(impl: (url: string) => Promise<Response> | Response): string[] {
  const urls: string[] = []
  vi.stubGlobal('fetch', (url: string) => {
    urls.push(url)
    return Promise.resolve(impl(url))
  })

  return urls
}

const ok = (html: string): Response => ({ ok: true, status: 200, text: async () => html }) as Response

const httpError = (status: number): Response =>
  ({ ok: false, status, text: async () => '' }) as Response

/** Let the fetch promise chain settle. */
const settle = () => new Promise<void>((r) => setTimeout(r, 0))

let container: HTMLElement

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
})

afterEach(async () => {
  // The next test has a document of its own.
  await resetScope('test')
  _resetServerIslands()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

/** Build a marker the way the server would have serialized it. */
function serverMarkup(attrs: Record<string, string>, fallback = '<span>fallback</span>'): HTMLElement {
  const el = document.createElement('pyreon-server-island')
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
  el.innerHTML = fallback
  container.appendChild(el)

  return el
}

describe('a mounted marker activates itself', () => {
  it('fetches its fragment on mount and swaps it in over the fallback', async () => {
    // The control for everything below: without this the failure specs
    // would pass against a marker that never activates at all.
    const urls = stubFetch(() => ok('<span class="live">Cart: 3</span>'))
    const Island = serverIsland(async () => Badge, {
      name: 'CartBadge',
      fallback: h('span', { class: 'ph' }, 'Cart'),
    })

    mount(h(Island, { count: 3 } as never), container)
    const el = container.querySelector('pyreon-server-island')!
    expect(el.innerHTML, 'the fallback renders first, for no-JS and pre-swap').toContain('Cart')

    await settle()
    expect(urls, 'the ref must have activated it').toHaveLength(1)
    expect(urls[0]).toContain('/_pyreon/fragment/CartBadge')
    expect(el.innerHTML, 'the fragment replaces the fallback').toBe('<span class="live">Cart: 3</span>')
    expect(el.getAttribute('data-pyreon-si'), 'and it is stamped').toBe('1')
  })

  it('encodes the props into the query string, escaped', async () => {
    // The props ride in a URL. A value carrying `&` or `#` would truncate
    // or split the query and the fragment would render with the WRONG
    // props — a personalization bug that looks like a server bug.
    const urls = stubFetch(() => ok('<b>x</b>'))
    const Island = serverIsland(async () => Badge, { name: 'Hostile' })
    mount(h(Island, { q: 'a&b#c=d' } as never), container)
    await settle()

    expect(urls[0]).toContain('?props=')
    const encoded = urls[0]!.split('?props=')[1]!
    expect(encoded, 'no raw & may reach the query').not.toContain('&')
    expect(encoded, 'no raw # either').not.toContain('#')
    expect(JSON.parse(decodeURIComponent(encoded))).toEqual({ q: 'a&b#c=d' })
  })

  it('omits the query entirely when there are no props', async () => {
    const urls = stubFetch(() => ok('<b>x</b>'))
    const Island = serverIsland(async () => Badge, { name: 'Bare' })
    mount(h(Island, {} as never), container)
    await settle()
    expect(urls[0]).toBe('/_pyreon/fragment/Bare')
  })

  it('dispatches a bubbling event so a page can react to the swap', async () => {
    // The only signal a host has that a hole filled in — used for
    // re-measuring layout or re-running an enhancement pass.
    stubFetch(() => ok('<b>done</b>'))
    const seen: string[] = []
    document.addEventListener('pyreon:server-island', (e) => {
      seen.push((e as CustomEvent<{ name: string }>).detail.name)
    })
    const Island = serverIsland(async () => Badge, { name: 'Evented' })
    mount(h(Island, {} as never), container)
    await settle()
    expect(seen, 'the event must reach the document, not stop at the marker').toEqual(['Evented'])
  })
})

describe('activation is idempotent across BOTH paths', () => {
  it('a self-activated marker is skipped by the document scan', async () => {
    // The load-bearing one. Both paths exist and both run in a hybrid app;
    // the stamp is all that stops every personalized fragment being
    // fetched twice — a doubled hit on the endpoint that exists precisely
    // because it is expensive per request.
    const urls = stubFetch(() => ok('<b>once</b>'))
    const Island = serverIsland(async () => Badge, { name: 'Twice' })
    mount(h(Island, {} as never), container)
    await settle()
    expect(urls).toHaveLength(1)

    activateServerIslands()
    await settle()
    expect(urls, 'the scan must not re-fetch an already-activated marker').toHaveLength(1)
  })

  it('calling the activator twice on the same element fetches once', async () => {
    // Note this is the spec that actually pins the stamp CHECK. The scan
    // spec above survives its removal, because the scan's selector carries
    // its own `:not([data-pyreon-si])` filter — two independent guards,
    // and only the direct/ref path depends on the one inside the function.
    // (Bisect-verified: removing the check fails only this spec.)
    const urls = stubFetch(() => ok('<b>once</b>'))
    const el = serverMarkup({ 'data-name': 'Solo' })
    activateServerIslandElement(el)
    activateServerIslandElement(el)
    await settle()
    expect(urls).toHaveLength(1)
  })

  it('the scan activates a SERVER-rendered marker that never mounted', async () => {
    // The static / no-full-hydrate host: markers arrive in the HTML with
    // no client component behind them, so the scan is the only path.
    const urls = stubFetch(() => ok('<b>scanned</b>'))
    const el = serverMarkup({ 'data-name': 'Static', 'data-props': '{"a":1}' })
    activateServerIslands()
    await settle()
    expect(urls[0]).toBe(`/_pyreon/fragment/Static?props=${encodeURIComponent('{"a":1}')}`)
    expect(el.innerHTML).toBe('<b>scanned</b>')
  })

  it('a base path prefixes the endpoint', async () => {
    // Sub-path deploys. Without the prefix the fetch 404s on every island.
    const urls = stubFetch(() => ok('<b>x</b>'))
    serverMarkup({ 'data-name': 'Prefixed' })
    activateServerIslands('/app')
    await settle()
    expect(urls[0]).toBe('/app/_pyreon/fragment/Prefixed')
  })

  it('a self-activating marker under a router base fetches under that base', async () => {
    // zero's `startClient` never calls the document scan; each marker
    // activates itself on mount. It used to pass no base, so under
    // `base: '/sub/'` it fetched `/_pyreon/fragment/…` at the host root.
    const urls = stubFetch(() => ok('<b>x</b>'))
    const router = createRouter({ routes: [{ path: '/', component: () => null }], mode: 'history', base: '/sub/', url: '/' })
    const Island = serverIsland(async () => Badge, { name: 'UnderBase' })
    const unmount = mount(h(RouterProvider, { router }, h(Island, {} as never)), container)
    try {
      await settle()
      expect(urls[0]).toBe('/sub/_pyreon/fragment/UnderBase')
    } finally {
      unmount()
      setActiveRouter(null)
    }
  })

  it('reads the base from ITS router, not whichever router is globally active', async () => {
    // Two routers: the island's own (`/a/`) and a later one (`/b/`) that is
    // the global active router by the time the ref fires. The base is read in
    // the component body (context first), so the island uses `/a`.
    const urls = stubFetch(() => ok('<b>x</b>'))
    const routerA = createRouter({ routes: [{ path: '/', component: () => null }], mode: 'history', base: '/a/', url: '/' })
    const routerB = createRouter({ routes: [{ path: '/', component: () => null }], mode: 'history', base: '/b/', url: '/' })
    const Island = serverIsland(async () => Badge, { name: 'OwnRouter' })
    const other = document.createElement('div')
    document.body.appendChild(other)
    const Late: ComponentFn = () => {
      setActiveRouter(routerB as never)
      return null
    }
    const unmount = mount(h(RouterProvider, { router: routerA }, h(Late, {}), h(Island, {} as never)), container)
    try {
      await settle()
      expect(urls[0]).toBe('/a/_pyreon/fragment/OwnRouter')
    } finally {
      unmount()
      setActiveRouter(null)
    }
  })

  it('with no router, a marker fetches under the base the app set (setServerIslandBase), never one from the page', async () => {
    const urls = stubFetch(() => ok('<b>x</b>'))
    setServerIslandBase('/sub/')
    serverMarkup({ 'data-name': 'Configured', 'data-base': '//evil.example' })
    activateServerIslands()
    await settle()
    expect(urls).toEqual(['/sub/_pyreon/fragment/Configured'])
  })

  it('an explicit base overrides the configured one', async () => {
    const urls = stubFetch(() => ok('<b>x</b>'))
    setServerIslandBase('/sub/')
    serverMarkup({ 'data-name': 'Override' })
    activateServerIslands('/other')
    await settle()
    expect(urls[0]).toBe('/other/_pyreon/fragment/Override')
  })

  it('a marker with NO name is stamped and never fetched', async () => {
    // Malformed markup must not produce a request to
    // `/_pyreon/fragment/null`, which the allowlist would reject anyway.
    const urls = stubFetch(() => ok('<b>x</b>'))
    const el = serverMarkup({})
    el.setAttribute('data-name', '')
    activateServerIslandElement(el)
    await settle()
    expect(urls, 'an empty name must not reach the endpoint').toHaveLength(0)
  })
})

describe('a failed fragment degrades to the fallback, never a broken page', () => {
  it('an HTTP error leaves the fallback and flags the marker', async () => {
    // The designed failure mode: the region keeps its structural shape.
    // Losing it would be worse than never having deferred it.
    stubFetch(() => httpError(500))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const el = serverMarkup({ 'data-name': 'Down' }, '<span class="ph">Cart</span>')
    activateServerIslandElement(el)
    await settle()

    expect(el.innerHTML, 'the fallback must survive').toBe('<span class="ph">Cart</span>')
    expect(el.getAttribute('data-island-error')).toBe('fragment-failed')
  })

  it('a REJECTED fetch is caught too — offline, DNS, CORS', async () => {
    // A rejection takes a different path from a non-ok response, and an
    // uncaught one here is an unhandled rejection at page level.
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const el = serverMarkup({ 'data-name': 'Offline' })
    expect(() => activateServerIslandElement(el)).not.toThrow()
    await settle()
    expect(el.getAttribute('data-island-error')).toBe('fragment-failed')
    expect(el.innerHTML).toBe('<span>fallback</span>')
  })

  it('a body that fails to read is caught as well', async () => {
    // `res.text()` can reject on a truncated response even when the
    // status said 200 — the await sits inside the same then().
    vi.stubGlobal('fetch', () =>
      Promise.resolve({ ok: true, status: 200, text: () => Promise.reject(new Error('truncated')) }),
    )
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const el = serverMarkup({ 'data-name': 'Truncated' })
    activateServerIslandElement(el)
    await settle()
    expect(el.getAttribute('data-island-error')).toBe('fragment-failed')
  })

  it('an island removed MID-FLIGHT is not swapped into', async () => {
    // Navigating away while the fragment is in flight. The fetch is
    // deliberately not aborted, so this guard is the entire teardown
    // story — without it the swap writes into a detached subtree and the
    // event dispatches from a node no longer in the document.
    let resolveBody!: (v: string) => void
    vi.stubGlobal('fetch', () =>
      Promise.resolve({
        ok: true,
        status: 200,
        text: () => new Promise<string>((r) => (resolveBody = r)),
      }),
    )
    const seen: string[] = []
    document.addEventListener('pyreon:server-island', () => seen.push('fired'))

    const el = serverMarkup({ 'data-name': 'Gone' }, '<span>ph</span>')
    activateServerIslandElement(el)
    // One turn so the response resolves and `res.text()` is entered — the
    // body is now genuinely in flight, which is the state being tested.
    await settle()
    el.remove()
    resolveBody('<b>too late</b>')
    await settle()

    expect(el.isConnected).toBe(false)
    expect(el.innerHTML, 'a detached marker must not be written to').toBe('<span>ph</span>')
    expect(seen, 'and must not dispatch from outside the document').toEqual([])
  })
})

describe('a reset while a fragment is on its way', () => {
  /** Answers each fragment request when the test says so, with the user the request was sent for. */
  const sentFor = (): { answer: (body?: string) => void; as: (user: string) => void; fail: () => void } => {
    let user = 'Ada'
    const open: { user: string; resolve: (r: Response) => void; reject: (e: Error) => void }[] = []
    vi.stubGlobal('fetch', () => {
      const sender = user

      return new Promise<Response>((resolve, reject) => open.push({ user: sender, resolve, reject }))
    })

    return {
      as: (next) => void (user = next),
      answer: () => {
        for (const request of open.splice(0)) request.resolve(ok(`<b>cart of ${request.user}</b>`))
      },
      fail: () => {
        for (const request of open.splice(0)) request.reject(new Error('offline'))
      },
    }
  }

  it('is not written, also when the next user has signed in; a marker made after it is filled', async () => {
    const requests = sentFor()
    const el = serverMarkup({ 'data-name': 'Cart' })
    activateServerIslands()
    await resetScope('user', { tabs: false })
    requests.as('Grace')
    const next = serverMarkup({ 'data-name': 'Cart' })
    activateServerIslands()
    requests.answer()
    await settle()

    expect(el.innerHTML).toBe('<span>fallback</span>')
    expect(el.hasAttribute('data-island-error')).toBe(false)
    expect(next.innerHTML).toBe('<b>cart of Grace</b>')
  })

  it('that fails afterwards reports nothing', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const requests = sentFor()
    const el = serverMarkup({ 'data-name': 'Cart' })
    activateServerIslands()
    await resetScope('user', { tabs: false })
    requests.fail()
    await settle()

    expect(el.innerHTML).toBe('<span>fallback</span>')
    expect(el.hasAttribute('data-island-error')).toBe(false)
    expect(logged).not.toHaveBeenCalled()
  })

  it('is not written by the retry after a 403 either', async () => {
    let answer = (): void => {}
    let asked = 0
    vi.stubGlobal('fetch', async (url: string) => {
      if (!url.includes('/_pyreon/fragment/')) {
        return ok('<pyreon-server-island data-name="Cart" data-props="" data-page="/" data-sig="s"></pyreon-server-island>')
      }
      if (++asked === 1) return httpError(403)
      await new Promise<void>((resolve) => (answer = resolve))

      return ok('<b>cart of Ada</b>')
    })
    const el = serverMarkup({ 'data-name': 'Cart' })
    activateServerIslands()
    await vi.waitFor(() => expect(asked).toBe(2))
    await resetScope('user', { tabs: false })
    answer()
    await settle()
    expect(el.innerHTML).toBe('<span>fallback</span>')
  })

  it.each([
    ['the 403 comes after it', 'fragment'],
    ['the signed marker comes after it', 'page'],
  ])('starts no retry when %s', async (_, waitsFor) => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const asked: string[] = []
    let answer = (): void => {}
    vi.stubGlobal('fetch', async (url: string) => {
      const kind = url.includes('/_pyreon/fragment/') ? 'fragment' : 'page'
      asked.push(kind)
      if (kind === waitsFor) await new Promise<void>((resolve) => (answer = resolve))

      return kind === 'fragment'
        ? httpError(403)
        : ok('<pyreon-server-island data-name="Cart" data-props="" data-page="/" data-sig="s"></pyreon-server-island>')
    })
    const el = serverMarkup({ 'data-name': 'Cart' })
    activateServerIslands()
    await vi.waitFor(() => expect(asked).toContain(waitsFor))
    const before = [...asked]
    await resetScope('user', { tabs: false })
    answer()
    await settle()

    expect(asked).toEqual(before)
    expect(el.innerHTML).toBe('<span>fallback</span>')
    expect(el.hasAttribute('data-island-error')).toBe(false)
    expect(logged).not.toHaveBeenCalled()
  })

  it('a marker that has not asked yet asks for nothing afterwards', async () => {
    const requests = stubFetch(() => ok('<b>cart of Grace</b>'))
    const el = serverMarkup({ 'data-name': 'Cart', 'data-props': '{"id":"ada"}' })
    await resetScope('user', { tabs: false })
    activateServerIslands()
    await settle()

    expect(requests).toEqual([])
    expect(el.innerHTML).toBe('<span>fallback</span>')
  })

  it('nor does one that arrives with the rest of the document; one an app renders meanwhile is filled', async () => {
    const requests = stubFetch(() => ok('<b>cart of Grace</b>'))
    Object.defineProperty(document, 'readyState', { configurable: true, get: () => 'loading' })
    await resetScope('user', { tabs: false })
    const Cart = serverIsland(async () => Badge, { name: 'LaterCart', fallback: h('i', null, 'sign in') })
    const header = document.createElement('header')
    container.appendChild(header)
    const unmount = mount(h(Cart, {} as never), header)
    const el = serverMarkup({ 'data-name': 'Cart', 'data-props': '{"id":"ada"}' })
    await settle()
    activateServerIslands()
    await settle()

    expect(requests).toEqual([expect.stringContaining('/LaterCart')])
    expect(header.textContent).toBe('cart of Grace')
    expect(el.innerHTML).toBe('<span>fallback</span>')
    unmount()
    Reflect.deleteProperty(document, 'readyState')
    document.dispatchEvent(new Event('DOMContentLoaded'))
  })

  it('is not written into a marker of the shell, which stays', async () => {
    const requests = sentFor()
    const Cart = serverIsland(async () => Badge, { name: 'ShellCart', fallback: h('i', null, 'sign in') })
    const unmount = mount(h('header', null, h(Cart, {} as never)), container)
    await resetScope('user', { tabs: false })
    requests.answer()
    await settle()
    expect(container.textContent).toBe('sign in')
    unmount()
  })
})

describe('signed fragments', () => {
  it('a server-signed marker sends its page and signature back unchanged', async () => {
    const urls = stubFetch(() => ok('<b>x</b>'))
    serverMarkup({ 'data-name': 'Signed', 'data-props': '{"a":1}', 'data-page': '/a b', 'data-sig': '9.x_y-z' })
    activateServerIslands()
    await settle()
    expect(urls[0]).toBe(
      `/_pyreon/fragment/Signed?props=${encodeURIComponent('{"a":1}')}&page=${encodeURIComponent('/a b')}&sig=9.x_y-z`,
    )
  })

  it('an unsigned (client-rendered) marker answered 403 takes the signed marker from the page render and retries once', async () => {
    // SPA navigation renders markers on the client, where nothing can sign
    // them. The current page's server render (through the same gates) can.
    const pageHtml =
      '<html><body><pyreon-server-island data-name="Nav" data-props="{&quot;q&quot;:1}" data-page="/here" data-sig="5.SIG">'
      + '</pyreon-server-island><pyreon-server-island data-name="Nav" data-props="{&quot;q&quot;:2}" data-page="/here" data-sig="5.OTHER">'
      + '</pyreon-server-island></body></html>'
    const urls = stubFetch((url) => {
      if (url.startsWith('/_pyreon/fragment/')) return url.includes('sig=') ? ok('<b>signed</b>') : httpError(403)
      return ok(pageHtml)
    })
    const Island = serverIsland(async () => Badge, { name: 'Nav' })
    mount(h('div', null, h(Island, { q: 1 } as never), h(Island, { q: 2 } as never)), container)
    await vi.waitFor(() => expect(container.querySelectorAll('b')).toHaveLength(2))

    const pageFetches = urls.filter((u) => !u.startsWith('/_pyreon/'))
    expect(pageFetches, 'both markers share ONE page fetch').toEqual([location.pathname + location.search])
    expect(urls).toContain(`/_pyreon/fragment/Nav?props=${encodeURIComponent('{"q":1}')}&page=%2Fhere&sig=5.SIG`)
    expect(urls).toContain(`/_pyreon/fragment/Nav?props=${encodeURIComponent('{"q":2}')}&page=%2Fhere&sig=5.OTHER`)
  })

  it('no signed marker with the same name and props on the page → the fallback stays, flagged', async () => {
    const urls = stubFetch((url) => (url.startsWith('/_pyreon/') ? httpError(403) : ok('<html><body></body></html>')))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const el = serverMarkup({ 'data-name': 'Lost' })
    activateServerIslandElement(el)
    await vi.waitFor(() => expect(el.getAttribute('data-island-error')).toBe('fragment-failed'))
    expect(urls.filter((u) => u.startsWith('/_pyreon/'))).toHaveLength(1)
    expect(el.innerHTML).toBe('<span>fallback</span>')
  })

  it('a page re-fetch that fails is not retried with an empty signature → the fallback stays, flagged', async () => {
    const urls = stubFetch((url) => (url.startsWith('/_pyreon/') ? httpError(403) : httpError(500)))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const el = serverMarkup({ 'data-name': 'PageDown' })
    activateServerIslandElement(el)
    await vi.waitFor(() => expect(el.getAttribute('data-island-error')).toBe('fragment-failed'))
    expect(urls).toEqual(['/_pyreon/fragment/PageDown', location.pathname + location.search])
    expect(el.innerHTML).toBe('<span>fallback</span>')
  })

  it('a host without DOMParser cannot read the page render, so it never fetches the page', async () => {
    vi.stubGlobal('DOMParser', undefined)
    const urls = stubFetch(() => httpError(403))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const el = serverMarkup({ 'data-name': 'NoParser' })
    activateServerIslandElement(el)
    await vi.waitFor(() => expect(el.getAttribute('data-island-error')).toBe('fragment-failed'))
    expect(urls).toEqual(['/_pyreon/fragment/NoParser'])
  })

  it('a host without location requests the validated fragment path as-is (no origin to leave)', async () => {
    vi.stubGlobal('location', undefined)
    const urls = stubFetch(() => ok('<b>here</b>'))
    const el = serverMarkup({ 'data-name': 'NoLocation', 'data-props': '{"a":1}' })
    activateServerIslandElement(el, '/sub/')
    await vi.waitFor(() => expect(el.innerHTML).toBe('<b>here</b>'))
    expect(urls).toEqual([`/sub/_pyreon/fragment/NoLocation?props=${encodeURIComponent('{"a":1}')}`])
  })
})

// The fragment response is inserted as HTML, so a crafted marker (markup an
// attacker got past a sanitizer that allows custom elements and `data-*`) must
// never choose where it is fetched from (#4768 review).
describe('a crafted marker cannot steer the fragment request', () => {
  const crafted: Array<[string, Record<string, string>]> = [
    ['data-base //evil', { 'data-name': 'X', 'data-base': '//evil.example' }],
    ['data-base /\\evil', { 'data-name': 'X', 'data-base': '/\\evil.example' }],
    ['data-base https://evil', { 'data-name': 'X', 'data-base': 'https://evil.example' }],
    ['data-base /a/../b', { 'data-name': 'X', 'data-base': '/a/../b' }],
    ['data-name with a slash', { 'data-name': '../../evil' }],
    ['data-name ..', { 'data-name': '..' }],
    ['data-name .', { 'data-name': '.' }],
    ['data-name with ?', { 'data-name': 'x?y=1' }],
    ['data-name with #', { 'data-name': 'x#y' }],
    ['data-name //evil', { 'data-name': '//evil.example/x' }],
  ]
  for (const [label, attrs] of crafted) {
    it(`${label}: no cross-origin request, one encoded path segment, nothing from elsewhere`, async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      const urls = stubFetch(() => ok('<img src=x onerror="window.__pwned = 1">'))
      const el = serverMarkup(attrs)
      activateServerIslands()
      await settle()
      const name = attrs['data-name']!
      if (!isIslandName(name)) {
        // Not a valid island name (a separator, `%`, all dots): refused before
        // any fetch — a decoding proxy could turn it into another path.
        expect(urls).toEqual([])
        expect(el.getAttribute('data-island-error')).toBe('fragment-refused')
        expect(el.innerHTML).toBe('<span>fallback</span>')

        return
      }
      expect(urls).toHaveLength(1)
      const url = new URL(urls[0]!, location.origin)
      expect(url.origin).toBe(location.origin)
      // The name is ONE encoded segment: it cannot add a segment, a query or a fragment.
      const segments = url.pathname.split('/')
      expect(segments.slice(0, 3)).toEqual(['', '_pyreon', 'fragment'])
      expect(segments).toHaveLength(4)
      expect(decodeURIComponent(segments[3]!)).toBe(name)
      expect(url.search).toBe('')
      expect(url.hash).toBe('')
    })
  }

  it('a crafted base passed by a caller is refused, not "fixed"', async () => {
    const urls = stubFetch(() => ok('<b>x</b>'))
    const el = serverMarkup({ 'data-name': 'X' })
    activateServerIslandElement(el, '//evil.example')
    await settle()
    expect(urls).toEqual([])
    expect(el.getAttribute('data-island-error')).toBe('fragment-refused')
  })

  it('setServerIslandBase keeps the previous base when a later one is refused', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    setServerIslandBase('/sub/')
    setServerIslandBase('sub')
    expect(warn).toHaveBeenCalledTimes(1)
    const urls = stubFetch(() => ok('<b>x</b>'))
    serverMarkup({ 'data-name': 'X' })
    serverMarkup({ 'data-name': 'Y' })
    activateServerIslands()
    await settle()
    expect(urls).toEqual(['/sub/_pyreon/fragment/X', '/sub/_pyreon/fragment/Y'])
    // One warning for the refused call, none per marker.
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('setServerIslandBase refuses a non-path base', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    setServerIslandBase('//evil.example/')
    const urls = stubFetch(() => ok('<b>x</b>'))
    serverMarkup({ 'data-name': 'X' })
    activateServerIslands()
    await settle()
    expect(urls).toEqual(['/_pyreon/fragment/X'])
  })

  it('a refused marker says why in dev', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    stubFetch(() => ok('<b>x</b>'))
    serverMarkup({ 'data-name': '..' })
    activateServerIslands()
    await settle()
    expect(String(warn.mock.calls[0]?.[0])).toMatch(/\[Pyreon\] server island "\.\.": not a valid island name/)
  })
})
