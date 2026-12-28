/**
 * #5262, real Chromium, shared by `@pyreon/server`'s client entry
 * (`guarded-route-hydration.browser.test.ts`) and `@pyreon/zero`'s
 * (`zero/src/tests/guarded-route-hydration.browser.test.ts`).
 *
 * A server-rendered page whose route has guards hydrates only after the
 * browser's own guards approved it. Until then the server's markup stays on
 * screen untouched (the same nodes, what the visitor typed, the focus) and
 * NO component of the route runs: no setup, no effect, no mount (where a page
 * starts its fetches). When the guards approve, hydration adopts the server's
 * nodes. When they refuse, redirect, throw, never settle, or the route's
 * preparation fails, nothing of the refused route ever runs (#5108). Nothing
 * in the page can switch that off: a loader-data blob carrying any flag is
 * still only loader data.
 */
import { onHydrationMismatch } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type Answer, ran, SERVER } from './guarded-route-hydration.fixture'

type Start = (host: HTMLElement) => () => void

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** What a component of `name` did, in `ran`. */
const lifecycleOf = (name: string): string[] => ran.filter((e) => e.startsWith(`${name}:`))

export function guardedHydrationSuite(entry: string, start: Start): void {
  const win = window as unknown as Record<string, unknown>
  let host: HTMLElement
  let errorSpy: ReturnType<typeof vi.spyOn>
  let dispose: (() => void) | undefined
  let observer: MutationObserver | undefined

  beforeEach(() => {
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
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

  /** The page `RouterView` shows: the id of the section (or layout) in it, `''` for none. */
  const shown = (): string => host.querySelector('[data-pyreon-router-view] > [id]')?.id ?? ''

  /**
   * Land on `url` as the server answered it in `mode`: type into the page's
   * input, focus it, start the client. Records every page shown from then on.
   * `blob`: the loader data the page came with (`null`: none), instead of the server's.
   */
  function land(url: string, mode: 'string' | 'stream', blob?: Record<string, unknown> | null) {
    const answer: Answer = SERVER[mode][url]!
    window.history.replaceState(null, '', url)
    host.innerHTML = answer.html
    const markup = host.innerHTML
    const input = host.querySelector<HTMLInputElement>('input')!
    input.value = 'typed'
    input.focus()
    const data = blob === undefined ? answer.blob : blob
    if (data) win.__PYREON_LOADER_DATA__ = data
    const pages: string[] = [shown()]
    observer = new MutationObserver(() => {
      if (pages.at(-1) !== shown()) pages.push(shown())
    })
    observer.observe(host, { childList: true, subtree: true })
    const mismatches: unknown[] = []
    const off = onHydrationMismatch((ctx) => mismatches.push(ctx))
    dispose = start(host)

    return { input, markup, mismatches, pages, off }
  }

  /** The server's nodes are on screen as they were: the same input, its value, the focus. */
  function expectServerNodes(input: HTMLInputElement): void {
    expect(host.querySelector(`#${input.id}`)).toBe(input)
    expect(input.isConnected).toBe(true)
    expect(input.value).toBe('typed')
    expect(document.activeElement).toBe(input)
  }

  /** While the browser's guard is pending: the markup is untouched and no component ran. */
  function expectPending(r: ReturnType<typeof land>, route: string): void {
    expectServerNodes(r.input)
    expect(host.innerHTML).toBe(r.markup)
    expect(lifecycleOf(route)).toEqual([])
    expect(ran.filter((e) => e.includes(':'))).toEqual([])
  }

  for (const mode of ['string', 'stream'] as const) {
    describe(`${entry}: hydrating a guarded route (${mode} mode, real Chromium)`, () => {
      it('a sync guard that returns true: adopted, the page runs once', async () => {
        const r = land('/sync', mode)
        await wait(30)
        r.off()
        expect(r.mismatches).toEqual([])
        expectServerNodes(r.input)
        expect(r.pages).toEqual(['sync'])
        expect(lifecycleOf('sync')).toEqual(['sync:setup', 'sync:effect', 'sync:mount'])
      })

      it('an async guard (50 ms): the markup untouched and nothing run while it is pending, then adopted', async () => {
        const r = land('/async', mode)
        await wait(15)
        expect(ran).toEqual(['async-guard'])
        expectPending(r, 'async')
        await wait(80)
        r.off()
        expect(r.mismatches).toEqual([])
        expectServerNodes(r.input)
        expect(r.pages).toEqual(['async'])
        expect(lifecycleOf('async')).toEqual(['async:setup', 'async:effect', 'async:mount'])
      })

      it('nested guarded layouts: adopted', async () => {
        const r = land('/nested/inner', mode)
        await wait(30)
        r.off()
        expect(r.mismatches).toEqual([])
        expectServerNodes(r.input)
        expect(host.querySelector('#nested')).not.toBeNull()
        expect(r.pages).toEqual(['nested'])
      })

      it("a guarded route with a loader: adopted, the server's data, the loader does not run again", async () => {
        const r = land('/loaded', mode)
        await wait(30)
        r.off()
        expect(r.mismatches).toEqual([])
        expectServerNodes(r.input)
        expect(host.querySelector('#loaded p')!.textContent).toBe('from the loader')
        expect(ran).not.toContain('loaded-loader')
      })

      it('middleware runs again in the browser, before the page, and its data is what that run wrote (#5350)', async () => {
        const r = land('/account/orders', mode)
        await wait(30)
        r.off()
        expect(r.mismatches).toEqual([])
        expectServerNodes(r.input)
        // The loader does not run again: its name came with the page.
        expect(host.querySelector('#account b')!.textContent).toBe('Ada')
        expect(ran.filter((e) => !/:(effect|mount)$/.test(e))).toEqual([
          'account-middleware',
          'account-guard',
          'account:setup',
          'orders:setup',
          'orders-data {"ranOn":"browser"}',
        ])
      })

      for (const [what, blob] of [
        ['no data at all', null],
        ['no entry for the loader', {}],
      ] as const) {
        it(`the page came with ${what}: its markup stays until the loader answered, then adopted; one run, after the guard`, async () => {
          const r = land('/loaded', mode, blob)
          await wait(15)
          expect(ran).toEqual(['loaded-guard', 'loaded-loader'])
          expectPending(r, 'loaded')
          await wait(80)
          r.off()
          expect(r.mismatches).toEqual([])
          expectServerNodes(r.input)
          expect(r.pages).toEqual(['loaded'])
          expect(host.querySelector('#loaded p')!.textContent).toBe('from the loader')
          expect(ran.filter((e) => !e.includes(':'))).toEqual(['loaded-guard', 'loaded-loader'])
          expect(lifecycleOf('loaded')).toEqual(['loaded:setup', 'loaded:effect', 'loaded:mount'])
        })
      }

      it('a lazy route component: adopted', async () => {
        const r = land('/lazy', mode)
        await wait(30)
        r.off()
        expect(r.mismatches).toEqual([])
        expectServerNodes(r.input)
        expect(r.pages).toEqual(['lazy'])
      })

      it('a route without guards: adopted, as before', async () => {
        const r = land('/open', mode)
        await wait(30)
        r.off()
        expect(r.mismatches).toEqual([])
        expectServerNodes(r.input)
      })

      it('a sync guard that refuses in the browser: nothing of the page ever runs', async () => {
        const r = land('/deny', mode)
        await wait(40)
        r.off()
        expect(window.location.pathname).toBe('/deny')
        expect(shown()).toBe('')
        expect(r.pages).toEqual(['deny', ''])
        expect(lifecycleOf('deny')).toEqual([])
      })

      it('an async guard that refuses in the browser: untouched while pending, then nothing of the page ever runs', async () => {
        const r = land('/deny-async', mode)
        await wait(10)
        expectPending(r, 'denyAsync')
        await wait(60)
        r.off()
        expect(shown()).toBe('')
        expect(r.pages).toEqual(['denyAsync', ''])
        expect(lifecycleOf('denyAsync')).toEqual([])
      })

      it('a guard that redirects in the browser: the target only, the refused page never runs', async () => {
        const r = land('/redirect', mode)
        await wait(10)
        expectPending(r, 'redirect')
        await wait(60)
        r.off()
        expect(window.location.pathname).toBe('/login')
        expect(shown()).toBe('login')
        expect(r.pages).toEqual(['redirect', 'login'])
        expect(lifecycleOf('redirect')).toEqual([])
        expect(lifecycleOf('login')).toEqual(['login:setup', 'login:effect', 'login:mount'])
      })

      it('a guard that throws in the browser: nothing of the page runs, the failure is reported', async () => {
        const r = land('/throws', mode)
        await wait(40)
        r.off()
        expect(shown()).toBe('')
        expect(r.pages).toEqual(['throws', ''])
        expect(lifecycleOf('throws')).toEqual([])
        expect(errorSpy).toHaveBeenCalled()
      })

      it('a guard that never settles: the markup stays untouched and nothing of the page runs', async () => {
        const r = land('/never', mode)
        await wait(80)
        r.off()
        expectPending(r, 'never')
      })

      it('superseded by a navigation that is then cancelled: neither page ever runs', async () => {
        const r = land('/slow-deny', mode)
        await wait(10)
        expectPending(r, 'slowDeny')
        // A back/forward step to a route whose guard refuses (the router is
        // internal to the entry; a popstate is how a page navigates it here).
        window.history.pushState(null, '', '/deny')
        window.dispatchEvent(new PopStateEvent('popstate'))
        await wait(100)
        r.off()
        // The second navigation ran its guard and was refused.
        expect(ran).toContain('deny-guard')
        expect(lifecycleOf('slowDeny')).toEqual([])
        expect(lifecycleOf('deny')).toEqual([])
        expect(shown()).toBe('')
      })

      it("a blob with an approval flag is only data: an async refusal still runs nothing of the page", async () => {
        const r = land('/deny-async', mode, { __pyreonApproved: true })
        await wait(10)
        expectPending(r, 'denyAsync')
        await wait(60)
        r.off()
        expect(shown()).toBe('')
        expect(lifecycleOf('denyAsync')).toEqual([])
      })
    })
  }

  describe(`${entry}: a lazy search that fails to load in the browser (real Chromium)`, () => {
    it('nothing of the page runs; the markup stays until the retries give up, then the failure is reported', async () => {
      const r = land('/validate-fails', 'string')
      await wait(100)
      expectPending(r, 'validateFails')
      // Past the retries (500 ms, 1 s, 2 s).
      await wait(4500)
      r.off()
      expect(lifecycleOf('validateFails')).toEqual([])
      expect(shown()).toBe('')
      expect(errorSpy).toHaveBeenCalled()
    }, 15_000)
  })
}
