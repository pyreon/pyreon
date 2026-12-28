/**
 * #5114 round 5, real Chromium: the reviewer's MF1 repro
 * (`guard-page-one-run-app.ts`). The server runs the denied navigation once:
 * the root middleware (`user`, `who=alice`), the root beforeEnter, then
 * `/secret`'s beforeEnter, which writes `who=DENIER` and denies. The page it
 * sends shows the state at the denial. The hydrating browser runs no guard
 * and never the denier; it runs the not-found page's own layout middleware
 * once, as on every hydrated page (that run is how `ctx.data` reaches the
 * browser: it is never sent), so `user` matches the server's.
 */
import { commands } from 'vitest/browser'
import { afterEach, describe, expect, it } from 'vitest'
import { load } from './_guard-page-store-hydration'

export function guardPageOneRun(mode: 'string' | 'stream'): void {
  const g = globalThis as Record<string, unknown>
  let host: HTMLElement | undefined
  let dispose: (() => void) | undefined

  afterEach(() => {
    dispose?.()
    dispose = undefined
    host?.remove()
    host = undefined
    delete g.__PYREON_TRANSFER__
    delete g.__PYREON_LOADER_DATA__
    window.history.replaceState(null, '', '/')
  })

  describe(`a denied navigation is one run; the hydrated page keeps the middleware data (${mode}, real Chromium)`, () => {
    it('server: each step once; browser: no guard, no denier, the layout middleware once; user as on the server', async () => {
      const { status, body, steps: serverSteps } = await commands.renderGuardStorePage(mode, '/secret', 'one-run')
      expect(status).toBe(404)
      // The server ran every step once, the denier included.
      expect(serverSteps).toEqual(['root.mw', 'root.enter', 'DENIER'])
      window.history.replaceState(null, '', '/secret')
      host = await load(body)
      const user = host.querySelector('#user')!
      const who = host.querySelector('#who')!
      // The page renders in the state at the denial: the denier's write stays.
      expect(user.textContent).toBe('user=alice-from-mw')
      expect(who.textContent).toBe('who=DENIER')

      const { App, routes, steps, useWho } = await import('./fixtures/guard-page-one-run-app')
      const { startClient } = await import('@pyreon/server/client')
      dispose = startClient({ App, routes, container: host })
      for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))

      // No guard and never the denier; the not-found page's own layout
      // middleware once (the channel `ctx.data` reaches the browser by).
      expect(steps).toEqual(['root.mw'])
      expect(host.querySelector('#nf')).not.toBeNull()
      expect(host.querySelector('#user')!.textContent).toBe('user=alice-from-mw')
      // `who` is NOT the server's `DENIER`: route middleware runs again in the
      // browser on hydration, as on every page (#5350), and the root
      // middleware writes `who=alice`. The same drift any page shows when its
      // middleware writes on every run; not a mismatch of the guard page.
      expect(useWho().store.who()).toBe('alice')
      expect(host.querySelector('#who')!.textContent).toBe('who=alice')

      // A client push into the denied route is one run too: each step once,
      // the not-found page in place, with the middleware data at the denial.
      const app = await import('./fixtures/guard-page-one-run-app')
      expect(await app.appRouter!.push('/about')).toBe('committed')
      steps.length = 0
      expect(await app.appRouter!.push('/secret')).toBe('committed')
      expect(steps).toEqual(['root.mw', 'root.enter', 'DENIER'])
      expect(host.querySelector('#nf')).not.toBeNull()
      expect(host.querySelector('#user')!.textContent).toBe('user=alice-from-mw')
      expect(host.querySelector('#who')!.textContent).toBe('who=DENIER')
    })
  })
}
