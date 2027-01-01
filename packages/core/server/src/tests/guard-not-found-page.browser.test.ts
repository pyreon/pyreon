import { h } from '@pyreon/core'
import { createRouter, hydrateLoaderData, RouterProvider } from '@pyreon/router'
import { hydrateRoot, onHydrationMismatch } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { startClient } from '../client'
import { App, appRouter, denyOnlyInBrowser, ran, routes, SERVER, teamAlone, teamInBrowser, teamRoutes } from './guard-not-found-page.fixture'

/**
 * #5114, real Chromium: the page the server answered for a guard's
 * `notFound()` hydrates through `startClient`. The server's nodes are adopted
 * (what the visitor typed survives), nothing of the denied route renders or
 * loads, no hydration mismatch, and the browser does not leave the page. A
 * client navigation into a denied route renders the not-found page IN PLACE
 * (no document load), or is cancelled when there is none. The server HTML
 * and blob are pinned in the fixture, which `guard-not-found-page.test.ts`
 * checks against the real handler.
 */
const win = window as unknown as Record<string, unknown>
let host: HTMLElement
let errorSpy: ReturnType<typeof vi.spyOn>
let dispose: (() => void) | undefined

beforeEach(() => {
  errorSpy = vi.spyOn(console, 'error')
  host = document.createElement('div')
  host.id = 'app'
  document.body.appendChild(host)
  ran.length = 0
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  errorSpy.mockRestore()
  vi.restoreAllMocks()
  delete win.__PYREON_LOADER_DATA__
  denyOnlyInBrowser(false)
  window.history.replaceState(null, '', '/')
})

/** The app's HTML without the anchor comments hydration adds. */
const markup = (el: HTMLElement): string => el.innerHTML.replaceAll('<!--pyreon-->', '')

/** `html` as the browser serializes it. */
const asParsed = (html: string): string => {
  const t = document.createElement('div')
  t.innerHTML = html
  return t.innerHTML
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
}

/**
 * Spies on the history writes from here on. Never a `history.length` delta:
 * Chromium caps it at 50, and a suite sharing one tab reaches the cap.
 */
function historyWrites(): { pushes: () => number; replacedPaths: () => string[] } {
  const push = vi.spyOn(window.history, 'pushState')
  const replace = vi.spyOn(window.history, 'replaceState')

  return {
    pushes: () => push.mock.calls.length,
    replacedPaths: () => replace.mock.calls.map((c) => new URL(String(c[2] ?? window.location.href), window.location.href).pathname),
  }
}

/** Land on `url` as the server answered it, type into `inputId`, start the client. */
async function land(url: string, answer: { html: string; blob: Record<string, unknown> }, inputId?: string, of = routes) {
  window.history.replaceState(null, '', url)
  const writes = historyWrites()
  host.innerHTML = answer.html
  const input = inputId ? host.querySelector<HTMLInputElement>(`#${inputId}`) : null
  if (input) {
    input.value = 'typed'
    input.focus()
  }
  win.__PYREON_LOADER_DATA__ = answer.blob
  const mismatches: unknown[] = []
  const off = onHydrationMismatch((ctx) => mismatches.push(ctx))
  dispose = startClient({ App, routes: of, container: host })
  await settle()
  off()

  return { input, mismatches, writes }
}

describe("hydrating a guard's not-found page (real Chromium)", () => {
  it('denied on both sides: the not-found page is adopted, the group never runs, no document load', async () => {
    const { mismatches, writes } = await land('/dash', SERVER.dash)
    expect(mismatches).toEqual([])
    expect(markup(host)).toBe(asParsed(SERVER.dash.html))
    // Nothing of the denied route: no component, no loader, no meta.
    expect(ran).not.toContain('group')
    expect(ran).not.toContain('group-loader')
    expect(ran).not.toContain('dash')
    expect(ran).not.toContain('dash-loader')
    // The page stays: same URL, no new history entry, no error logged.
    expect(window.location.pathname).toBe('/dash')
    expect(writes.pushes()).toBe(0)
    expect(errorSpy).not.toHaveBeenCalled()
  })

  it("a deeper layout's page (/shop) is adopted inside /shop", async () => {
    const { mismatches } = await land('/shop/item', SERVER.shopItem)
    expect(markup(host)).toBe(asParsed(SERVER.shopItem.html))
    expect(mismatches).toEqual([])
    expect(ran).not.toContain('item')
    expect(window.location.pathname).toBe('/shop/item')
  })

  it.each(['/board', '/unknown'])("a group with its own not-found page refused %s: the root layout's page is adopted", async (url) => {
    const { mismatches, input } = await land(url, SERVER.board, 'root-nf-q', teamRoutes)
    expect(markup(host)).toBe(asParsed(SERVER.board.html))
    expect(mismatches).toEqual([])
    expect([input?.isConnected, input?.value]).toEqual([true, 'typed'])
    expect(ran).not.toContain('team')
    expect(errorSpy).not.toHaveBeenCalled()
  })

  // A `false` leaves the page of the server where it is, until there is another one (#5495).
  it("a group says false to an address without a page, only in the browser: the page above it takes the place of the server's", async () => {
    const mismatches: unknown[] = []
    const off = onHydrationMismatch((ctx) => mismatches.push(ctx))
    await land('/unknown', SERVER.unknown, undefined, teamInBrowser)
    await vi.waitFor(() => expect(host.querySelector('#root-nf')).not.toBeNull())
    off()
    expect(markup(host)).toBe(asParsed(SERVER.board.html))
    expect(ran).not.toContain('team')
    expect(mismatches).toEqual([])
    expect(errorSpy).not.toHaveBeenCalled()
  })

  it("the same without a page above it: the server's stays, and nothing of the app runs", async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await land('/unknown', SERVER.unknown, undefined, teamAlone)
    await vi.waitFor(() => expect(warn).toHaveBeenCalledWith(expect.stringContaining('"/unknown" was refused')))
    expect(markup(host)).toBe(asParsed(SERVER.unknown.html))
    expect(ran).toEqual([])
  })

  it("denied only in the browser: the browser's guard decides, as on a navigation (its not-found page), no document load", async () => {
    denyOnlyInBrowser(true)
    await land('/dash', SERVER.dashBrowserOnly)
    // The code that picks the page loads with the first denial.
    await vi.waitFor(() => expect(host.querySelector('#root-nf')).not.toBeNull())
    expect(host.querySelector('#dash')).toBeNull()
    expect(host.querySelector('#group')).toBeNull()
    expect(window.location.pathname).toBe('/dash')
  })

  it('a stale path in the blob (a deploy changed the tree) still hydrates a not-found page, never a throw', async () => {
    const { mismatches } = await land('/dash', { html: SERVER.dash.html, blob: { ...SERVER.dash.blob, __pyreonNotFound: '/gone/after/deploy' } })
    expect(mismatches).toEqual([])
    expect(host.querySelector('#root-nf')).not.toBeNull()
    expect(ran).not.toContain('group')
    expect(errorSpy).not.toHaveBeenCalled()
  })

  it('a hand-built client whose router has no guardNotFound value still hydrates the page the server sent (never blank); its next denial cancels', async () => {
    window.history.replaceState(null, '', '/dash')
    host.innerHTML = SERVER.dash.html
    const router = createRouter({ routes, mode: 'history' })
    hydrateLoaderData(router as never, SERVER.dash.blob)
    const mismatches: unknown[] = []
    const off = onHydrationMismatch((ctx) => mismatches.push(ctx))
    await router.preloadComponents('/dash')
    dispose = hydrateRoot(host, h(RouterProvider, { router }, h(App, null)))
    await settle()
    off()
    expect(mismatches).toEqual([])
    expect(markup(host)).toBe(asParsed(SERVER.dash.html))
    expect(ran).not.toContain('group')
    expect(await router.push('/home')).toBe('committed')
    await settle()
    expect(await router.push('/shop/item')).toBe('cancelled')
    await settle()
    expect(window.location.pathname).toBe('/home')
    expect(host.querySelector('#home')?.textContent).toBe('home')
  })

  // `startClient` hydrates after the initial navigation's guards decided
  // (#5262), so the server's nodes are adopted, not rebuilt.
  describe('the server nodes are adopted', () => {
    it('the not-found page: the same input, its value and the focus', async () => {
      const { input } = await land('/dash', SERVER.dash, 'root-nf-q')
      expect(host.querySelector('#root-nf-q')).toBe(input)
      expect(input!.value).toBe('typed')
      expect(document.activeElement).toBe(input)
    })

    it("/home (the page the navigations below start from)", async () => {
      const { mismatches } = await land('/home', SERVER.home)
      expect(mismatches).toEqual([])
      expect(markup(host)).toBe(asParsed(SERVER.home.html))
    })
  })
})

/** A marker on this document: a document load would lose it. */
const SENTINEL = '__pyreonGuardNotFoundSentinel'

describe('a client navigation into a denied route (real Chromium)', () => {
  async function fromHome() {
    await land('/home', SERVER.home)
    win[SENTINEL] = true
    const root = host.querySelector('#root')
    const navigations = performance.getEntriesByType('navigation').length

    return { root, navigations, writes: historyWrites() }
  }
  afterEach(() => {
    delete win[SENTINEL]
  })

  it("renders the not-found page above the denier in place: the URL moves, the root layout's node stays, no document load", async () => {
    const { root, navigations, writes } = await fromHome()
    ran.length = 0
    expect(await appRouter!.push('/dash')).toBe('committed')
    await settle()
    expect(window.location.pathname).toBe('/dash')
    // One new history entry, for /dash.
    expect(writes.pushes()).toBe(1)
    expect(host.querySelector('#root')).toBe(root)
    expect(host.querySelector('#root-nf')).not.toBeNull()
    expect(host.querySelector('#home')).toBeNull()
    // Nothing of the denied group: no component, no loader.
    expect(ran.filter((r) => r.startsWith('group') || r.startsWith('dash'))).toEqual([])
    expect(win[SENTINEL]).toBe(true)
    expect(performance.getEntriesByType('navigation').length).toBe(navigations)
    // A deeper layout's page, then back to a real page.
    expect(await appRouter!.push('/shop/item')).toBe('committed')
    await settle()
    expect(host.querySelector('#shop-nf')).not.toBeNull()
    expect(await appRouter!.push('/home')).toBe('committed')
    await settle()
    expect(host.querySelector('#home')?.textContent).toBe('home')
    expect(win[SENTINEL]).toBe(true)
    expect(errorSpy).not.toHaveBeenCalled()
  })

  it('no not-found page above the denier (/bare/x): cancelled, nothing moves, no document load', async () => {
    const { root, navigations, writes } = await fromHome()
    const html = host.innerHTML
    const state: unknown = window.history.state
    expect(await appRouter!.push('/bare/x')).toBe('cancelled')
    await settle()
    expect(window.location.pathname).toBe('/home')
    expect(writes.pushes()).toBe(0)
    // The entry on screen is not moved, and its state is untouched.
    expect(writes.replacedPaths().every((p) => p === '/home')).toBe(true)
    expect(window.history.state).toEqual(state)
    expect(host.querySelector('#root')).toBe(root)
    expect(host.innerHTML).toBe(html)
    expect(win[SENTINEL]).toBe(true)
    expect(performance.getEntriesByType('navigation').length).toBe(navigations)
  })
})
