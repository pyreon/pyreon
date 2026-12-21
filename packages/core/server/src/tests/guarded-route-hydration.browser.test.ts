import { onHydrationMismatch } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { startClient } from '../client'
import { App, type Answer, ran, routes, SERVER } from './guarded-route-hydration.fixture'

/**
 * #5262, real Chromium: a server-rendered page whose route has guards is
 * hydrated through `startClient`, and hydration ADOPTS the server's nodes
 * (the same elements, what the visitor typed, the focus) while the browser's
 * guards run. Before the fix the initial gate (#5108) exposed no route while
 * they ran, so `RouterView` hydrated nothing and rebuilt the page when they
 * approved. Only a different decision in the browser changes what is shown
 * (a redirect, a refusal), and never through a third page or a blank one in
 * between. An SPA (no server markup) still shows nothing before its guards
 * approve, which is what the gate is for.
 *
 * The server's answers are pinned in the fixture, which
 * `guarded-route-hydration.test.ts` checks against the real handler.
 */
const win = window as unknown as Record<string, unknown>
let host: HTMLElement
let errorSpy: ReturnType<typeof vi.spyOn>
let dispose: (() => void) | undefined
let observer: MutationObserver | undefined

beforeEach(() => {
  errorSpy = vi.spyOn(console, 'error')
  host = document.createElement('div')
  host.id = 'app'
  document.body.appendChild(host)
  ran.length = 0
})

afterEach(() => {
  observer?.disconnect()
  dispose?.()
  dispose = undefined
  host.remove()
  errorSpy.mockRestore()
  delete win.__PYREON_LOADER_DATA__
  window.history.replaceState(null, '', '/')
})

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** The page `RouterView` shows: the id of the section (or layout) in it, `''` for none. */
const shown = (): string => host.querySelector('[data-pyreon-router-view] > [id]')?.id ?? ''

/**
 * Land on `url` as the server answered it in `mode`, type into the page's
 * input and focus it, then start the client. Records every page shown from
 * then on.
 */
async function land(url: string, mode: 'string' | 'stream', settleMs = 20) {
  const answer: Answer = SERVER[mode][url]!
  window.history.replaceState(null, '', url)
  host.innerHTML = answer.html
  const input = host.querySelector<HTMLInputElement>('input')!
  input.value = 'typed'
  input.focus()
  if (answer.blob) win.__PYREON_LOADER_DATA__ = answer.blob
  const pages: string[] = [shown()]
  observer = new MutationObserver(() => {
    if (pages.at(-1) !== shown()) pages.push(shown())
  })
  observer.observe(host, { childList: true, subtree: true })
  const mismatches: unknown[] = []
  const off = onHydrationMismatch((ctx) => mismatches.push(ctx))
  dispose = startClient({ App, routes, container: host })
  await wait(settleMs)
  off()

  return { input, mismatches, pages }
}

/** The server's nodes were adopted: the same input, its value, the focus. */
function expectAdopted(input: HTMLInputElement): void {
  expect(host.querySelector(`#${input.id}`)).toBe(input)
  expect(input.isConnected).toBe(true)
  expect(input.value).toBe('typed')
  expect(document.activeElement).toBe(input)
}

for (const mode of ['string', 'stream'] as const) {
  describe(`hydrating a guarded route the server approved (${mode} mode, real Chromium)`, () => {
    it('a sync guard that returns true: adopted, never blank', async () => {
      const { input, mismatches, pages } = await land('/sync', mode)
      expect(mismatches).toEqual([])
      expectAdopted(input)
      expect(pages).toEqual(['sync'])
      expect(ran).toContain('sync-guard')
      expect(errorSpy).not.toHaveBeenCalled()
    })

    it('an async guard (50 ms) that returns true: interactive while it runs, adopted, never blank', async () => {
      const { input, mismatches, pages } = await land('/async', mode, 10)
      // Hydrated before the guard settled.
      expect(ran).toEqual(['async-guard', 'async'])
      expectAdopted(input)
      await wait(80)
      expect(mismatches).toEqual([])
      expectAdopted(input)
      expect(pages).toEqual(['async'])
    })

    it('nested guarded layouts: adopted', async () => {
      const { input, mismatches, pages } = await land('/nested/inner', mode)
      expect(mismatches).toEqual([])
      expectAdopted(input)
      expect(host.querySelector('#nested')).not.toBeNull()
      expect(pages).toEqual(['nested'])
    })

    it("a guarded route with a loader: adopted, the server's data, the loader does not run again", async () => {
      const { input, mismatches } = await land('/loaded', mode)
      expect(mismatches).toEqual([])
      expectAdopted(input)
      expect(host.querySelector('#loaded p')!.textContent).toBe('from the loader')
      expect(ran).not.toContain('loaded-loader')
    })

    it('a lazy route component: adopted', async () => {
      const { input, mismatches, pages } = await land('/lazy', mode)
      expect(mismatches).toEqual([])
      expectAdopted(input)
      expect(pages).toEqual(['lazy'])
    })

    it('a route without guards: adopted, as before', async () => {
      const { input, mismatches } = await land('/open', mode)
      expect(mismatches).toEqual([])
      expectAdopted(input)
    })

    it('a guard that redirects only in the browser: the server page, then the target, nothing in between', async () => {
      const { pages } = await land('/redirect', mode, 40)
      expect(window.location.pathname).toBe('/login')
      expect(shown()).toBe('login')
      expect(pages).toEqual(['redirect', 'login'])
    })

    it('a guard that refuses only in the browser: the server page is taken away, nothing else shows', async () => {
      const { pages } = await land('/deny', mode, 40)
      expect(window.location.pathname).toBe('/deny')
      expect(shown()).toBe('')
      expect(pages).toEqual(['deny', ''])
    })

    it('a guard that throws only in the browser: the page is taken away and the failure reported', async () => {
      const { pages } = await land('/throws', mode, 40)
      expect(shown()).toBe('')
      expect(pages).toEqual(['throws', ''])
      expect(errorSpy).toHaveBeenCalled()
    })
  })
}

describe('an SPA (no server markup) still shows nothing before its guards approve (#5108)', () => {
  it('an async guard: nothing while it runs, the page once it approves', async () => {
    window.history.replaceState(null, '', '/async')
    dispose = startClient({ App, routes, container: host })
    await wait(10)
    expect(shown()).toBe('')
    expect(ran).not.toContain('async')
    await wait(80)
    expect(shown()).toBe('async')
  })

  it('a refusing guard: the page never renders', async () => {
    window.history.replaceState(null, '', '/deny')
    dispose = startClient({ App, routes, container: host })
    await wait(40)
    expect(shown()).toBe('')
    expect(ran).not.toContain('deny')
  })
})
