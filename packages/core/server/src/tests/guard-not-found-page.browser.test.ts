import { onHydrationMismatch } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { startClient } from '../client'
import { App, denyOnlyInBrowser, ran, routes, SERVER } from './guard-not-found-page.fixture'

/**
 * #5114, real Chromium: the page the server answered for a guard's
 * `notFound()` hydrates through `startClient`. The server's nodes are adopted
 * (what the visitor typed survives), nothing of the denied route renders or
 * loads, no hydration mismatch, and the browser does not leave the page (a
 * document load here would loop). The server HTML and blob are pinned in the
 * fixture, which `guard-not-found-page.test.ts` checks against the real
 * handler.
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

/** Land on `url` as the server answered it, type into `inputId`, start the client. */
async function land(url: string, answer: { html: string; blob: Record<string, unknown> }, inputId?: string) {
  window.history.replaceState(null, '', url)
  const entries = window.history.length
  host.innerHTML = answer.html
  const input = inputId ? host.querySelector<HTMLInputElement>(`#${inputId}`) : null
  if (input) {
    input.value = 'typed'
    input.focus()
  }
  win.__PYREON_LOADER_DATA__ = answer.blob
  const mismatches: unknown[] = []
  const off = onHydrationMismatch((ctx) => mismatches.push(ctx))
  dispose = startClient({ App, routes, container: host })
  await settle()
  off()

  return { input, mismatches, entries }
}

describe("hydrating a guard's not-found page (real Chromium)", () => {
  it('denied on both sides: the not-found page is adopted, the group never runs, no document load', async () => {
    const { mismatches, entries } = await land('/dash', SERVER.dash)
    expect(mismatches).toEqual([])
    expect(markup(host)).toBe(asParsed(SERVER.dash.html))
    // Nothing of the denied route: no component, no loader, no meta.
    expect(ran).not.toContain('group')
    expect(ran).not.toContain('group-loader')
    expect(ran).not.toContain('dash')
    expect(ran).not.toContain('dash-loader')
    // The page stays: same URL, no new history entry, no error logged.
    expect(window.location.pathname).toBe('/dash')
    expect(window.history.length).toBe(entries)
    expect(errorSpy).not.toHaveBeenCalled()
  })

  it("a deeper layout's page (/shop) is adopted inside /shop", async () => {
    const { mismatches } = await land('/shop/item', SERVER.shopItem)
    expect(markup(host)).toBe(asParsed(SERVER.shopItem.html))
    expect(mismatches).toEqual([])
    expect(ran).not.toContain('item')
    expect(window.location.pathname).toBe('/shop/item')
  })

  it("denied only in the browser: the server's real page wins, no document load", async () => {
    denyOnlyInBrowser(true)
    const dash = () => host.querySelector('#dash')
    const { mismatches } = await land('/dash', SERVER.dashBrowserOnly)
    expect(mismatches).toEqual([])
    expect(dash()?.textContent).toBe('dash')
    expect(markup(host)).toBe(asParsed(SERVER.dashBrowserOnly.html))
    // Hydrated from the server's data: no loader ran in the browser.
    expect(ran.filter((r) => r.endsWith('-loader'))).toEqual([])
    expect(window.location.pathname).toBe('/dash')
    expect(errorSpy).not.toHaveBeenCalled()
  })

  it('a stale path in the blob (a deploy changed the tree) still hydrates a not-found page, never a throw', async () => {
    const { mismatches } = await land('/dash', { html: SERVER.dash.html, blob: { ...SERVER.dash.blob, __pyreonNotFound: '/gone/after/deploy' } })
    expect(mismatches).toEqual([])
    expect(host.querySelector('#root-nf')).not.toBeNull()
    expect(ran).not.toContain('group')
    expect(errorSpy).not.toHaveBeenCalled()
  })

  // #5262 (main): hydrating any page whose route has a guard rebuilds its DOM
  // instead of adopting it (the initial gate exposes no route while the
  // browser's guards run). These flip to passing when it is fixed.
  describe('the server nodes are adopted (fails until #5262)', () => {
    it.fails('the not-found page: the same input, its value and the focus', async () => {
      const { input } = await land('/dash', SERVER.dash, 'root-nf-q')
      expect(host.querySelector('#root-nf-q')).toBe(input)
      expect(input!.value).toBe('typed')
      expect(document.activeElement).toBe(input)
    })

    it.fails("the server's real page when only the browser denies", async () => {
      denyOnlyInBrowser(true)
      const { input } = await land('/dash', SERVER.dashBrowserOnly, 'dash')
      expect(host.querySelector('#dash')).toBe(input)
    })
  })
})
